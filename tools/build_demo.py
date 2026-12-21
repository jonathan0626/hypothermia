"""Render a manual-only static site without constructing the weather client."""

from dataclasses import asdict
from pathlib import Path
import shutil
import sys

from flask import Flask, render_template

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from thermal import model

ASSETS = [
    "hypothermia.css",
    "images/alpine.webp", "images/mark.svg", "images/sleeping-bag.webp",
    "js/app.js", "js/chart.js", "js/history.js", "js/model.js",
    "js/parameters.js", "js/records.js", "js/ui.js", "js/weather.js",
    "styles/base.css", "styles/preferences.css", "styles/results.css", "styles/simulation.css",
]


def build():
    app = Flask(__name__, template_folder=str(ROOT / "templates"))
    constants = {
        "fields": {k: asdict(v) for k, v in model.INPUTS.items()},
        "hours": model.HOURS, "reference": model.REFERENCE_C,
        "sigma": model.STEFAN_BOLTZMANN, "heat": model.SPECIFIC_HEAT, "flux": model.SOURCE_FLUX,
    }
    with app.app_context():
        page = render_template("hypothermia.html", inputs=model.INPUTS, weather_enabled=False, demo=constants)

    target = ROOT / "dist"
    allowed = {"index.html", ".nojekyll"} | {"static/" + name for name in ASSETS}
    if target.is_symlink():
        raise RuntimeError("Use a local dist directory")
    for path in target.rglob("*"):
        if path.is_symlink() or (path.is_file() and path.relative_to(target).as_posix() not in allowed):
            raise RuntimeError(f"Unexpected build artifact {path}. Use a clean directory.")
    for name in ASSETS:
        output = target / "static" / name
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / "static" / name, output)
    (target / "index.html").write_text(page, encoding="utf-8")
    (target / ".nojekyll").touch()
    print("Built dist/ with manual weather controls and the local solver.")


if __name__ == "__main__":
    build()
