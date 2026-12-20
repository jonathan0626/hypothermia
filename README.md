# Hypothermia

**An interactive heat transfer simulation for alpine conditions.** Change the wind, air temperature or sleeping bag insulation and explore a 12-hour temperature curve.

[Run locally](#run-locally) · [Model and equations](docs/model.md) · [API](#api) · [Tests](#tests)

![Traditional Chinese simulator showing a mountain sunrise, editable conditions and a sleeping bag with a 5 cm thickness marker](docs/screens/desktop.webp)

> [!IMPORTANT]
> This is an educational model of an insulated cylinder. It cannot predict a person's core temperature, establish safe exposure times or rate outdoor equipment.

## Try an experiment

Start with the **Hehuanshan demo** at −8 °C and 3 m/s. Keep the 5 cm insulation and run the simulation. The curve starts at 37.00 °C, reaches the 35 °C reference at roughly 6 h 55 min and ends at 33.87 °C. Switch to 8 cm and rerun to see how insulation changes the heat balance.

![Dark results view showing a 12-hour curve, its six-hour reading and a 35 degree reference line](docs/screens/desktop-result.webp)

- **Inspect** hourly values with touch, a pointer or arrow keys. Save the chart as PNG or export its 13 readings as CSV.
- **Compare** up to 20 runs in local history. Reload the inputs, share the latest summary or export the history as CSV.
- **Customize** body parameters, colors and language. Traditional Chinese and English share the same forms and units.

<details>
<summary><strong>Mobile screenshots</strong></summary>

<p align="center">
  <img width="42%" src="docs/screens/mobile.webp" alt="Mobile setup with expandable body and weather settings">
  &nbsp;&nbsp;
  <img width="42%" src="docs/screens/mobile-result.webp" alt="Mobile chart with a touch cursor and result summary">
</p>

</details>

## Run locally

Use Python 3.11 or newer. Flask serves the page, local assets and JSON endpoints. The manual simulation runs without a weather account or a JavaScript build step.

```bash
git clone https://github.com/jonathan0626/hypothermia.git
cd hypothermia
```

For the redesign preview, run `git switch codex/alpine-thermal-lab` before setup. Create a virtual environment with `python -m venv .venv`, then activate it.

| macOS / Linux | Windows PowerShell |
| --- | --- |
| `source .venv/bin/activate` | `.\.venv\Scripts\Activate.ps1` |

```bash
python -m pip install -r requirements.txt
python app.py
```

Open [localhost:5000](http://127.0.0.1:5000/). The built-in server binds to loopback with debugging disabled.

### Optional weather observations

Set `CWA_API_KEY` in the **server environment** before startup to enable **Local weather**. See the [CWA developer guide](https://opendata.cwa.gov.tw/devManual/description) and [hourly station dataset O-A0001-001](https://opendata.cwa.gov.tw/dataset/observation/O-A0001-001). The example file documents the variable. Flask does not need a key for manual input.

The browser requests location only on demand. The server compares coordinates against a five-minute station cache and selects the closest valid reading within 50 km and 90 minutes. It never forwards user coordinates to CWA. Manual edits take precedence over late weather responses. Station conditions can differ significantly from conditions at a campsite.

## Architecture

| Component | Responsibility |
| --- | --- |
| [Flask adapter](app.py) | Renders form bounds, checks JSON requests and maps failures to HTTP responses. |
| [Thermal model](thermal/model.py) | Validates SI inputs and solves the energy balance analytically, including the reference crossing between samples. |
| [Weather client](thermal/weather.py) | Handles server-side authentication, station quality checks, timeouts and caching. |
| [Interface](static/js/app.js) | Connects views, inputs and saved simulation snapshots. [Chart](static/js/chart.js) draws responsive SVG without a remote dependency. |
| [History](static/js/history.js) | Validates stored scenarios, limits retention and preserves valid legacy inputs for recalculation. |

The [model notes](docs/model.md) explain the assumptions, equations, units and validation ranges. Constant heat production and fixed weather can produce unrealistic temperatures. The model omits thermoregulation, moisture and ground contact.

## API

Both endpoints accept JSON objects up to 8 KiB. API lengths use **metres**. The interface converts centimetres before submission.

```bash
curl http://127.0.0.1:5000/predict_hypo \
  -H 'Content-Type: application/json' \
  -d '{"Tenv_C": -8, "Vwind": 3, "Tbag": 0.05}'
```

| Endpoint | Response |
| --- | --- |
| `POST /predict_hypo` | `times` and `temps` from hour 0 through 12, `reference_c`, and `t_loss` in hours. Zero means the initial value was at or below the line. `null` means no crossing during the run. `flag8` remains for legacy clients. |
| `POST /api/weather` | Accepts `lat` and `lon`. Returns station name, temperature, wind speed, distance and observation time. |

Invalid inputs return `400` with a JSON error code. Weather lookup returns `404` for no recent station, `502` for upstream failure or `503` when unconfigured.

## Tests

With the virtual environment active and Node.js 22+ installed, run the same checks as [CI](.github/workflows/ci.yml).

```bash
python -m unittest discover -s tests -v
npm ci --ignore-scripts
npm test
npx playwright install --only-shell chromium
npm run test:ui
```

The browser tests use an isolated loopback server, synthetic location data and four viewport sizes. Screenshots go to `build/`. No live CWA requests or personal browser profiles are needed.

---

[Jonathan Peng](https://github.com/jonathan0626) · The alpine landscape and sleeping bag illustration were generated for this project. The charts and screenshots use the running application.
