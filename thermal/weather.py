"""Find a recent CWA observation without sending user coordinates upstream."""

import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
from math import asin, cos, radians, sin, sqrt
from threading import Lock
from time import monotonic
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .model import INPUTS

# O-A0001-001 covers all stations at the top of each hour.
# https://opendata.cwa.gov.tw/opendatadoc/Observation/O-A0001-001.pdf
_FEED = "https://opendata.cwa.gov.tw/api/v1/rest/datastore/O-A0001-001?format=JSON"
_MAX_BYTES = 4 * 1024 * 1024
_MAX_DISTANCE_KM = 50
_MAX_AGE = timedelta(minutes=90)
_CLOCK_SKEW = timedelta(minutes=5)
_CACHE_SECONDS = 300
_RETRY_SECONDS = 30


class WeatherError(Exception):
    """A public error code safe to return from the weather endpoint."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


@dataclass(frozen=True)
class _Station:
    name: str
    lat: float
    lon: float
    temperature_c: float
    wind_ms: float
    observed_at: datetime


def _valid_location(lat, lon) -> bool:
    # JSON booleans are int subclasses. Bounds also rule out NaN and infinity.
    return (
        type(lat) in (int, float)
        and -90 <= lat <= 90
        and type(lon) in (int, float)
        and -180 <= lon <= 180
    )


def _station(row) -> _Station | None:
    """Skip incomplete rows, CWA's X and -99 sentinels, and unsupported values."""
    try:
        name = row["StationName"]
        if not isinstance(name, str) or len(name) > 128 or not name.isprintable():
            return None
        name = name.strip()
        if not name:
            return None
        point = next(
            coord
            for coord in row["GeoInfo"]["Coordinates"]
            if isinstance(coord, dict) and coord.get("CoordinateName") == "WGS84"
        )
        weather = row["WeatherElement"]
        values = (
            point["StationLatitude"],
            point["StationLongitude"],
            weather["AirTemperature"],
            weather["WindSpeed"],
        )
        if any(isinstance(value, bool) for value in values):
            return None
        lat, lon, temp, wind = map(float, values)
        when = datetime.fromisoformat(row["ObsTime"]["DateTime"])
    except (KeyError, TypeError, ValueError, OverflowError, StopIteration):
        return None

    temperature, speed = INPUTS["Tenv_C"], INPUTS["Vwind"]
    if (
        when.tzinfo is None
        or not _valid_location(lat, lon)
        or lon == -99
        or not temperature.minimum <= temp <= temperature.maximum
        or not speed.minimum <= wind <= speed.maximum
    ):
        return None
    return _Station(name, lat, lon, temp, wind, when)


def _distance_km(lat: float, lon: float, station: _Station) -> float:
    """Great-circle distance using the haversine formula."""
    dlat = radians(station.lat - lat)
    dlon = radians(station.lon - lon)
    longitude_weight = cos(radians(lat)) * cos(radians(station.lat))
    a = sin(dlat / 2) ** 2 + longitude_weight * sin(dlon / 2) ** 2
    return 2 * 6371.0 * asin(sqrt(min(a, 1.0)))


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class WeatherService:
    """One instance per app. Only the station list is shared between requests."""

    def __init__(self, api_key: str | None, *, opener=None, now=_utc_now):
        self._key = (api_key or "").strip()
        self._open = opener or build_opener(_NoRedirect).open
        self._now = now
        self._lock = Lock()
        self._cached: tuple[_Station, ...] | None = None
        self._expires = float("-inf")

    def _download(self) -> tuple[_Station, ...]:
        request = Request(_FEED, headers={"Accept": "application/json"})
        request.add_unredirected_header("Authorization", self._key)
        with self._open(request, timeout=5) as response:
            if response.status != 200:
                raise WeatherError("unavailable")
            raw = response.read(_MAX_BYTES + 1)
        if len(raw) > _MAX_BYTES:
            raise WeatherError("unavailable")
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("success") not in (True, "true"):
            raise WeatherError("unavailable")
        rows = data["records"]["Station"]
        if not isinstance(rows, list):
            raise WeatherError("unavailable")
        return tuple(station for row in rows if (station := _station(row)) is not None)

    def _stations(self) -> tuple[_Station, ...]:
        # Coalesce simultaneous refreshes and briefly back off after failures.
        with self._lock:
            if monotonic() >= self._expires:
                try:
                    self._cached = self._download()
                except HTTPError as error:
                    error.close()
                    self._cached = None
                except (
                    OSError, HTTPException, WeatherError, ValueError,
                    TypeError, KeyError, RecursionError,
                ):
                    self._cached = None
                ttl = _RETRY_SECONDS if self._cached is None else _CACHE_SECONDS
                self._expires = monotonic() + ttl
            if self._cached is None:
                raise WeatherError("unavailable")
            return self._cached

    def nearest(self, lat: float, lon: float) -> dict:
        """Return the nearest usable station and distance for one request."""
        if not _valid_location(lat, lon):
            raise WeatherError("invalid_location")
        if not self._key:
            raise WeatherError("unconfigured")

        stations = self._stations()
        now = self._now()
        best = None
        distance = _MAX_DISTANCE_KM
        for station in stations:
            if not -_CLOCK_SKEW <= now - station.observed_at <= _MAX_AGE:
                continue
            km = _distance_km(lat, lon, station)
            if km < distance or (
                km == distance
                and (best is None or station.observed_at > best.observed_at)
            ):
                best, distance = station, km

        if best is None:
            raise WeatherError("no_station")
        return {
            "station": best.name,
            "temperature_c": best.temperature_c,
            "wind_ms": best.wind_ms,
            "distance_km": round(distance, 2),
            "observed_at": best.observed_at.isoformat(),
        }
