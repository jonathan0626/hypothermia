"""HTTP adapter. The thermal model and weather client are independent of Flask."""

import os

from flask import Flask, jsonify, render_template, request
from werkzeug.exceptions import BadRequest

from thermal.model import INPUTS, ValidationError, simulate
from thermal.weather import WeatherError, WeatherService


def create_app(config=None, *, weather_service=None):
    app = Flask(__name__)
    app.config.from_mapping(MAX_CONTENT_LENGTH=8192, CWA_API_KEY=os.getenv("CWA_API_KEY", ""))
    if config:
        app.config.update(config)
    key = app.config["CWA_API_KEY"].strip()
    weather = weather_service if weather_service is not None else WeatherService(key)

    @app.after_request
    def headers(response):
        response.headers.update({
            "Content-Security-Policy": (
                "default-src 'self'; object-src 'none'; base-uri 'none'; "
                "frame-ancestors 'none'; form-action 'none'; img-src 'self' blob: data:; "
                "style-src 'self' 'unsafe-inline'"
            ),
            "X-Content-Type-Options": "nosniff",
            "Permissions-Policy": "geolocation=(self)",
            "Referrer-Policy": "no-referrer",
        })
        if request.method == "POST":
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.errorhandler(413)
    def too_large(_):
        return jsonify(error="payload_too_large"), 413

    @app.before_request
    def require_json():
        if request.method == "POST" and request.endpoint in ("predict", "observation"):
            if not request.is_json:
                return jsonify(error="json_required"), 415
            try:
                request.get_json()  # Flask caches the parsed value for the view.
            except (BadRequest, RecursionError):
                return jsonify(error="invalid_json"), 400

    @app.get("/")
    def index():
        return render_template(
            "hypothermia.html", inputs=INPUTS, weather_enabled=bool(key)
        )

    @app.post("/predict_hypo")
    def predict():
        try:
            return jsonify(simulate(request.get_json()))
        except ValidationError as error:
            return jsonify(error="invalid_input", field=error.field), 400

    @app.post("/api/weather")
    def observation():
        data = request.get_json()
        if not isinstance(data, dict) or data.keys() != {"lat", "lon"}:
            return jsonify(error="invalid_location"), 400
        try:
            return jsonify(weather.nearest(data["lat"], data["lon"]))
        except WeatherError as error:
            status = {"invalid_location": 400, "unconfigured": 503, "no_station": 404}
            return jsonify(error=error.code), status.get(error.code, 502)

    return app


app = create_app()

if __name__ == "__main__":
    app.run(host="127.0.0.1", debug=False)
