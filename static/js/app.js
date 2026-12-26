import { drawChart } from "./chart.js";
import { simulate } from "./model.js";
import { applyInputs, initParameters, readInputs, syncSteppers } from "./parameters.js";
import { initRecords, remember, renderHistory, runLabel } from "./records.js";
import { byId, downloadCSV, language, notify, post, readSetting, saveSetting, t, translate, validate } from "./ui.js";
import { cancelWeather, conditions, displayConditions, initWeather, manualWeather } from "./weather.js";

const form = byId("simulation");
const demo = byId("thermal-model");
const model = demo ? JSON.parse(demo.textContent) : null;
let snapshot;
let chart;
let pendingRun;

function view() {
  const name = location.hash.slice(1);
  if (name === "results" && snapshot) return name;
  return ["settings", "history"].includes(name) ? name : "simulate";
}

function summaries() {
  syncSteppers();
  const value = (key) => form.elements[key].value || "—";
  byId("person-summary").textContent = value("M") + " cm · " + value("Wkg") + " kg";
}

function cancelRun() {
  if (!pendingRun) return;
  pendingRun.abort();
  pendingRun = null;
  byId("run").disabled = false;
}

function onEdit() {
  cancelRun();
  summaries();
  byId("error").hidden = true;
  refreshConditions();
}

function refreshConditions() {
  const showingResult = view() === "results";
  displayConditions(showingResult ? snapshot.conditions : conditions());
  if (!showingResult) return;
  const input = readInputs();
  const changed = Object.keys(input).some((key) => input[key] !== snapshot.input[key]);
  byId("stale").hidden = !changed;
  form.classList.toggle("changed", changed);
}

function duration(hours) {
  if (hours === null) return t("未達", "Not reached");
  if (hours === 0) return "0 h";
  const minutes = Math.round(hours * 60);
  if (!minutes) return "< 1 min";
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}

function showResults() {
  const { result } = snapshot;
  const last = result.temps.at(-1);
  const delta = last - result.temps[0];
  byId("end-value").textContent = last.toFixed(2);
  byId("delta").textContent = `${delta > 0 ? "+" : ""}${delta.toFixed(2)} °C`;
  byId("crossing").textContent = duration(result.t_loss);
  byId("insulation").textContent = `${+(snapshot.input.Tbag * 100).toFixed(3)} cm`;
  chart = drawChart(byId("chart"), result, language());
  refreshConditions();
}

function render(moveFocus = true) {
  const page = view();
  const results = page === "results";
  const lab = results || page === "simulate";
  summaries();
  byId("lab").hidden = !lab;
  byId("history").hidden = page !== "history";
  byId("settings").hidden = page !== "settings";
  byId("results").hidden = !results;
  document.body.classList.toggle("has-results", results);
  if (!results) byId("stale").hidden = true;
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === `#${lab ? "simulate" : page}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  chart?.destroy();
  chart = null;
  byId("title").textContent = results ? t("模擬結果", "Results") : t("山野低溫模擬", "Alpine heat loss");
  byId("action").textContent = results ? t("重新模擬", "Run again") : t("模擬 12 小時", "Simulate 12 hours");
  if (page === "history") renderHistory();
  if (results) showResults();
  else if (lab) displayConditions(conditions());
  const heading = lab ? byId("title") : byId(page).querySelector("h1");
  document.title = `${heading.textContent} · Hypothermia`;
  if (moveFocus) {
    heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

form.onsubmit = async (event) => {
  event.preventDefault();
  if (byId("run").disabled) return;
  // A previous edit may be hidden after a resize or browser navigation.
  const invalid = form.querySelector("input:invalid");
  if (invalid && view() === "results" && !invalid.closest(".bag") && matchMedia("(max-width: 760px)").matches) {
    history.replaceState(null, "", "#simulate");
    render();
  }
  if (!validate(form)) return;
  // Run exactly the conditions on screen, even if a weather lookup is pending.
  cancelWeather();
  const input = readInputs();
  const submitted = conditions();
  pendingRun = new AbortController();
  const { signal } = pendingRun;
  byId("error").hidden = true;
  byId("run").disabled = true;
  try {
    const result = model ? simulate(input, model) : await post("/predict_hypo", input, signal);
    if (signal.aborted) return;
    await remember(input, result, signal);
    if (signal.aborted) return;
    snapshot = { input, conditions: submitted, result };
    if (location.hash === "#results") render();
    else location.hash = "results";
  } catch {
    if (signal.aborted) return;
    byId("error").textContent = t("模擬失敗，請確認數值與伺服器連線後再試。", "Simulation failed. Check inputs and server connection, then try again.");
    byId("error").hidden = false;
  } finally {
    // A canceled request may settle after its replacement has already started.
    if (pendingRun?.signal === signal) {
      pendingRun = null;
      byId("run").disabled = false;
    }
  }
};

byId("png").onclick = async () => {
  try {
    await chart.download(runLabel(snapshot));
  } catch {
    notify(t("圖表下載失敗，請改用 CSV。", "Chart download failed. Try the CSV export."));
  }
};

byId("hourly").onclick = () => {
  const { times, temps } = snapshot.result;
  const rows = times.map((hour, i) => `${hour},${temps[i].toFixed(4)}`);
  downloadCSV(runLabel(snapshot).filename + ".csv", ["hours,temperature_c", ...rows].join("\r\n"));
};

byId("language").onchange = ({ target }) => {
  translate(target.value);
  saveSetting("hypoLanguage", language());
  render(false);
};

translate(readSetting("hypoLanguage"));
initParameters(onEdit);
initWeather(onEdit);
initRecords((input) => {
  applyInputs(input);
  manualWeather();
  onEdit();
  location.hash = "simulate";
});
window.addEventListener("hashchange", () => {
  cancelWeather();
  cancelRun();
  render();
});
render(false);
