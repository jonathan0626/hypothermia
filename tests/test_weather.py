"""Offline fixtures for the CWA REST datastore contract."""

import io
import json
import unittest
from datetime import datetime, timedelta
from unittest.mock import Mock, patch
from urllib.error import HTTPError

from thermal.weather import WeatherError, WeatherService


NOW = datetime.fromisoformat("2026-01-12T09:00:00+08:00")


def station(name="甲站", lat="24", lon="121", *, temp="8.2", wind="3.5", when=NOW):
    return {
        "StationName": name,
        "ObsTime": {"DateTime": when.isoformat()},
        "GeoInfo": {
            "Coordinates": [
                {
                    "CoordinateName": "TWD67",
                    "StationLatitude": 24,
                    "StationLongitude": 121,
                },
                {
                    "CoordinateName": "WGS84",
                    "StationLatitude": lat,
                    "StationLongitude": lon,
                },
            ]
        },
        "WeatherElement": {"AirTemperature": temp, "WindSpeed": wind},
    }


class Response(io.BytesIO):
    status = 200


def feed(*stations):
    data = {"success": "true", "records": {"Station": stations}}
    return Response(json.dumps(data).encode())


class WeatherTests(unittest.TestCase):
    def setUp(self):
        self.now = NOW
        self.opener = Mock()
        self.service = WeatherService(
            "fixture", opener=self.opener, now=lambda: self.now
        )

    def assert_error(self, code, lat=24, lon=121):
        with self.assertRaises(WeatherError) as caught:
            self.service.nearest(lat, lon)
        self.assertEqual(caught.exception.code, code)
        self.assertEqual(str(caught.exception), code)

    def test_unconfigured_never_contacts_cwa(self):
        for key in (None, "", "   "):
            self.service = WeatherService(key, opener=self.opener)
            self.assert_error("unconfigured")
        self.opener.assert_not_called()

    def test_invalid_coordinates_rejected_before_lookup(self):
        invalid = (True, False, "24", None, [], {}, float("inf"), float("nan"), 10**400)
        for bad in invalid:
            with self.subTest(value=bad):
                self.assert_error("invalid_location", lat=bad)
                self.assert_error("invalid_location", lon=bad)
        for sign in (-1, 1):
            self.assert_error("invalid_location", lat=90.01 * sign)
            self.assert_error("invalid_location", lon=180.01 * sign)
        self.opener.assert_not_called()

    def test_nearest_uses_wgs84_and_preserves_calm_wind_and_timestamp(self):
        self.opener.return_value = feed(
            station("較遠", lat=24.3),
            station("山頂", lat=24.1, wind=0, temp="-2.5"),
            station("較舊", lat=24.1, when=NOW - timedelta(hours=1)),
            station("山谷", lat=24.2),
        )
        self.assertEqual(
            self.service.nearest(24, 121),
            {
                "station": "山頂",
                "temperature_c": -2.5,
                "wind_ms": 0,
                "distance_km": 11.12,
                "observed_at": NOW.isoformat(),
            },
        )

    def test_upstream_receives_fixed_url_and_header_only(self):
        self.opener.return_value = feed(station())
        self.service.nearest(24.01234, 121.04321)
        (request,), kwargs = self.opener.call_args
        self.assertEqual(
            request.full_url,
            "https://opendata.cwa.gov.tw/api/v1/rest/datastore/O-A0001-001?format=JSON",
        )
        self.assertIsNone(request.data)
        self.assertEqual(request.unredirected_hdrs["Authorization"], "fixture")
        self.assertEqual(kwargs["timeout"], 5)

    def test_skips_missing_invalid_and_out_of_model_observations(self):
        twd_only = station()
        twd_only["GeoInfo"]["Coordinates"].pop()
        self.opener.return_value = feed(
            {}, None, twd_only, station(" "), station("a" * 129),
            station(lat="NaN"), station(lon=True),
            station(temp="-99"), station(temp=51), station(temp="X"),
            station(wind="-99"), station(wind=False), station(wind="inf"),
            station(wind=61), station(when=NOW.replace(tzinfo=None)),
            station("有效", lon=121.1),
        )
        self.assertEqual(self.service.nearest(24, 121)["station"], "有效")

    def test_no_usable_station_within_range(self):
        self.opener.return_value = feed(
            station(lat=24.46),
            station(lon=-99),
            station(when=NOW - timedelta(minutes=91)),
            station(when=NOW + timedelta(minutes=6)),
        )
        self.assert_error("no_station")
        self.assert_error("no_station", 24, -99)
        self.assert_error("no_station", -90, 180)

    def test_check_freshness_even_on_cache_hit(self):
        self.opener.return_value = feed(station(when=NOW - timedelta(minutes=90)))
        self.service.nearest(24, 121)
        self.now += timedelta(seconds=1)
        self.assert_error("no_station")
        self.opener.assert_called_once()

    @patch("thermal.weather.monotonic")
    def test_cache_shares_only_the_feed_and_refreshes_once_expired(self, clock):
        clock.return_value = 0
        self.opener.side_effect = [
            feed(station(), station("乙站", lon=122)), feed(station("更新"))
        ]
        self.assertEqual(self.service.nearest(24, 121)["station"], "甲站")
        clock.return_value = 299
        self.assertEqual(self.service.nearest(24, 122)["station"], "乙站")
        self.opener.assert_called_once()
        clock.return_value = 300
        self.assertEqual(self.service.nearest(24, 121)["station"], "更新")
        self.assertEqual(self.opener.call_count, 2)

    @patch("thermal.weather.monotonic")
    def test_failed_refresh_drops_old_data_and_backs_off(self, clock):
        clock.return_value = 0
        self.opener.side_effect = [
            feed(station()), TimeoutError("sensitive"), feed(station())
        ]
        self.service.nearest(24, 121)
        clock.return_value = 300
        self.assert_error("unavailable")
        clock.return_value = 329
        self.assert_error("unavailable")
        self.assertEqual(self.opener.call_count, 2)
        clock.return_value = 330
        self.service.nearest(24, 121)
        self.assertEqual(self.opener.call_count, 3)

    def test_network_errors_and_bad_responses_are_not_exposed(self):
        for result in (
            HTTPError("https://example.invalid/", 403, "sensitive", {}, io.BytesIO()),
            Response(b"not JSON"), Response(b"[]"), Response(b'{"success":"false"}'),
            Response(b'{"success":true,"records":{"Station":{}}}'),
            Response(b'{"success":true}'), Response(b"[" * 2000),
        ):
            with self.subTest(result=result):
                self.service = WeatherService("fixture", opener=self.opener)
                self.opener.side_effect = [result]
                self.assert_error("unavailable")

    @patch("thermal.weather._MAX_BYTES", 32)
    def test_oversized_body_stops_after_one_extra_byte(self):
        response = feed(station())
        response.read = Mock(wraps=response.read)
        self.opener.return_value = response
        self.assert_error("unavailable")
        response.read.assert_called_once_with(33)
