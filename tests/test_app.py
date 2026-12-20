"""Exercise the Flask HTTP boundary without a server or a live CWA account."""

import unittest
from html.parser import HTMLParser
from unittest.mock import Mock, patch
from urllib.parse import urlsplit

from app import create_app
from thermal.model import INPUTS, simulate
from thermal.weather import WeatherError, WeatherService


class PageMarkup(HTMLParser):
    def __init__(self):
        super().__init__()
        self.sources = []
        self.fields = {}
        self.form = None

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "script" and attributes.get("type") != "application/json":
            self.sources.append(attributes.get("src"))
        elif tag == "form":
            self.form = attributes.get("id")
        elif tag == "input" and self.form == "simulation":
            self.fields[attributes["name"]] = attributes

    def handle_endtag(self, tag):
        if tag == "form":
            self.form = None


class AppTests(unittest.TestCase):
    def setUp(self):
        self.config = {"TESTING": True, "CWA_API_KEY": ""}
        self.weather = Mock(spec=WeatherService)
        app = create_app(self.config, weather_service=self.weather)
        self.client = app.test_client()

    def assert_error(self, response, status, code):
        self.assertEqual(response.status_code, status)
        self.assertTrue(response.is_json)
        self.assertEqual(response.json["error"], code)
        self.assertTrue(response.cache_control.no_store)

    @patch.dict("os.environ", CWA_API_KEY="private-test-key")
    def test_homepage_serves_local_scripts_without_exposing_the_weather_key(self):
        client = create_app({"TESTING": True}).test_client()
        response = client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, "text/html")
        self.assertIn("default-src 'self'", response.headers["Content-Security-Policy"])
        html = response.get_data(as_text=True)
        self.assertIn("Hypothermia", html)
        self.assertNotIn("private-test-key", html)

        page = PageMarkup()
        page.feed(html)
        self.assertTrue(page.sources)
        for src in page.sources:
            with self.subTest(src=src):
                self.assertTrue(src)
                url = urlsplit(src)
                self.assertFalse(url.scheme or url.netloc)
                self.assertTrue(url.path.startswith("/static/"))
                with client.get(src) as script:
                    self.assertEqual(script.status_code, 200)
                    self.assertNotIn(b"private-test-key", script.data)

    def test_form_values_and_bounds_convert_to_the_model_units(self):
        page = PageMarkup()
        page.feed(self.client.get("/").get_data(as_text=True))
        self.assertEqual(page.fields.keys(), INPUTS.keys())
        scenario = {}
        for name, spec in INPUTS.items():
            with self.subTest(name=name):
                field = page.fields[name]
                scale = float(field["data-scale"])
                self.assertEqual(scale, 100 if name in ("M", "Wshould", "Tbag") else 1)
                self.assertAlmostEqual(float(field["min"]) / scale, spec.minimum)
                self.assertAlmostEqual(float(field["max"]) / scale, spec.maximum)
                scenario[name] = float(field["value"]) / scale
        response = self.client.post("/predict_hypo", json=scenario)
        self.assertEqual(response.status_code, 200)

    def test_prediction_serializes_model_output_without_caching(self):
        for data in ({}, {"Tenv_C": -8, "Vwind": 3}, {"T0": 35}):
            with self.subTest(data=data):
                response = self.client.post("/predict_hypo", json=data)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json, simulate(data))
                self.assertTrue(response.cache_control.no_store)
        self.weather.nearest.assert_not_called()

    def test_model_errors_identify_the_offending_field(self):
        for data, field in (([], "body"), ({"M": 170}, "M"), ({"Vwind": True}, "Vwind")):
            with self.subTest(data=data):
                response = self.client.post("/predict_hypo", json=data)
                self.assert_error(response, 400, "invalid_input")
                self.assertEqual(response.json["field"], field)

    def test_post_endpoints_require_well_formed_bounded_json(self):
        at_limit = b"{}".ljust(8192)
        accepted = self.client.post(
            "/predict_hypo", data=at_limit, content_type="application/json"
        )
        self.assertEqual(accepted.status_code, 200)
        for path in ("/predict_hypo", "/api/weather"):
            with self.subTest(path=path):
                text = self.client.post(path, data="{}", content_type="text/plain")
                self.assert_error(text, 415, "json_required")
                for body in ("{", "[" * 2000):
                    broken = self.client.post(
                        path, data=body, content_type="application/json"
                    )
                    self.assert_error(broken, 400, "invalid_json")
                large = self.client.post(
                    path, data=at_limit + b" ", content_type="application/json"
                )
                self.assert_error(large, 413, "payload_too_large")
        self.weather.nearest.assert_not_called()

    def test_weather_returns_only_the_observation(self):
        observation = {
            "station": "山頂",
            "temperature_c": -2.5,
            "wind_ms": 0,
            "distance_km": 11.12,
            "observed_at": "2026-01-12T09:00:00+08:00",
        }
        self.weather.nearest.return_value = observation
        response = self.client.post("/api/weather", json={"lat": 24.2, "lon": 121.1})
        self.weather.nearest.assert_called_once_with(24.2, 121.1)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json, observation)
        self.assertTrue(response.cache_control.no_store)

    def test_weather_requires_exactly_two_coordinate_fields(self):
        for data in ([], {}, {"lat": 24}, {"lon": 121}, {"lat": 24, "lon": 121, "z": 5}):
            with self.subTest(data=data):
                response = self.client.post("/api/weather", json=data)
                self.assert_error(response, 400, "invalid_location")
        self.weather.nearest.assert_not_called()

    @patch("thermal.weather.build_opener")
    def test_weather_validation_and_missing_configuration_work_offline(self, opener):
        client = create_app(self.config).test_client()
        bad = client.post("/api/weather", json={"lat": 91, "lon": 121})
        self.assert_error(bad, 400, "invalid_location")
        result = client.post("/api/weather", json={"lat": 24, "lon": 121})
        self.assert_error(result, 503, "unconfigured")
        opener.return_value.open.assert_not_called()

    def test_weather_service_errors_map_to_public_http_codes(self):
        for code, status in (("no_station", 404), ("unavailable", 502)):
            with self.subTest(code=code):
                self.weather.nearest.side_effect = WeatherError(code)
                response = self.client.post("/api/weather", json={"lat": 24, "lon": 121})
                self.assert_error(response, status, code)
