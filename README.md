![Hypothermia Simulator — a 12-hour sleeping bag heat transfer model with optional CWA weather observations](docs/cover.png)

<p align="center">
  <a href="https://jonathan0626.github.io/hypothermia/"><img src="./docs/demo.svg" width="232" alt="Run the Hypothermia Simulator"></a>
  <br>
  <sub>Set temperature and wind manually. Live CWA observations require the local app.</sub>
</p>

<p align="center">
  <a href="#run-locally"><strong>Run locally</strong></a> &nbsp;·&nbsp;
  <a href="docs/model.md">Model and equations</a> &nbsp;·&nbsp;
  <a href="#api">API</a> &nbsp;·&nbsp;
  <a href="#tests">Tests</a>
</p>

Change the air temperature, wind speed and insulation thickness on your phone. Run the model to see how the temperature changes over 12 hours.

![Two phone screens showing the Hehuanshan setup and its interactive 12-hour temperature chart](docs/screens/mobile-pair.webp)

<p align="center">
  <a href="docs/screens/mobile.webp">Setup</a> &nbsp;·&nbsp;
  <a href="docs/screens/mobile-result.webp">Results</a>
</p>

> [!IMPORTANT]
> This educational model represents an insulated cylinder. It cannot predict a person's core temperature, establish safe exposure times or rate outdoor equipment.

## Compare two thicknesses

Run the **Hehuanshan demo** with 5 cm of insulation. On the results screen, select 8 cm and run again. Both runs use −8 °C air, 3 m/s wind and an initial temperature of 37 °C.

| Insulation | Model temperature at 12 h | Time to 35 °C |
| --- | ---: | ---: |
| 5 cm | 33.87 °C | 6 h 55 min |
| 8 cm | 40.00 °C | No crossing |

Open **History** and tap **Compare** on the 5 cm run (A), then the 8 cm run (B). The table shows which inputs changed. The 12-hour difference is **+6.14 °C** (B − A), calculated before rounding.

At 8 cm, the cylinder generates heat faster than it loses it. The [model](docs/model.md) keeps heat production constant and omits thermoregulation, moisture and ground contact.

- **Read the curve.** Tap, drag horizontally or use the arrow keys to inspect each hour. Download the chart as PNG or the 13 readings as CSV. Both filenames and the PNG caption identify the air temperature, wind and insulation used for that run.
- **Revisit a run.** History keeps the latest 20 runs in your browser and syncs across tabs. Reload inputs, share the latest summary or export the history.
- **Set defaults.** Save body measurements and choose Traditional Chinese or English.

If your browser blocks local storage or runs out of space, a new run is marked **This tab only**. Export it as CSV before closing or reloading the tab.

<details>
<summary><strong>Desktop views</strong></summary>

![Desktop setup with editable weather and a 5 cm sleeping bag](docs/screens/desktop.webp)

![Inputs alongside the temperature curve, 12-hour result and reference crossing](docs/screens/desktop-result.webp)

</details>

## Run locally

Use Python 3.11 or newer. Flask serves the page, local assets and JSON endpoints. The manual simulation runs without a weather account or a JavaScript build step.

```bash
git clone https://github.com/jonathan0626/hypothermia.git
cd hypothermia
```

Create a virtual environment with `python -m venv .venv`, then activate it.

| macOS / Linux | Windows PowerShell |
| --- | --- |
| `source .venv/bin/activate` | `.\.venv\Scripts\Activate.ps1` |

```bash
python -m pip install -r requirements.txt
python app.py
```

Open [localhost:5000](http://127.0.0.1:5000/). The built-in server binds to loopback with debugging disabled.

### Browser demo

Run `python tools/build_demo.py` and serve `dist/` over HTTP to preview the Pages build. The browser calculates the curve locally using the same model parameters. Adjust the weather manually. The public site does not request your location or include a weather key.

### Optional weather observations

Set `CWA_API_KEY` in the **server environment** before startup to enable **Local weather**. See the [example configuration](.env.example), [CWA developer guide](https://opendata.cwa.gov.tw/devManual/description) and [hourly station dataset O-A0001-001](https://opendata.cwa.gov.tw/dataset/observation/O-A0001-001).

The browser requests location only on demand. Editing the weather, starting a simulation or leaving the view cancels a pending lookup. If the browser returns coordinates after cancellation, the app discards them before contacting the server.

The server compares coordinates against a five-minute station cache and selects the closest valid reading within 50 km and 90 minutes. It never forwards user coordinates to CWA. Station conditions can differ significantly from conditions at a campsite.

## Architecture

| Component | Responsibility |
| --- | --- |
| [Flask adapter](app.py) | Renders form bounds, checks JSON requests and maps failures to HTTP responses. |
| [Thermal model](thermal/model.py) | Validates SI inputs and solves the energy balance analytically, including the reference crossing between samples. |
| [Weather client](thermal/weather.py) | Handles server-side authentication, station quality checks, timeouts and caching. |
| [Interface](static/js/app.js) | Connects views, inputs and saved simulation snapshots. [Chart](static/js/chart.js) draws responsive SVG without a remote dependency. |
| [History](static/js/history.js) | Validates stored scenarios, preserves legacy inputs and refreshes records before each update. [History controls](static/js/records.js) serialize writes across tabs when Web Locks are available. |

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
python tools/build_demo.py
python tests/check_demo.py
npm ci --ignore-scripts
npm test
npx playwright install --only-shell chromium
npm run test:ui
```

The browser tests use an isolated loopback server, synthetic location data and six viewport sizes from 320 to 1440 pixels wide. Touch tests cover changing inputs, reading the chart and scrolling past it. Screenshots go to `build/`. No live CWA requests or personal browser profiles are needed.

---

The cover, alpine landscape and sleeping bag are generated illustrations. The charts and screenshots come from the running application.
