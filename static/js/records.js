import { compareRuns, createHistory, HISTORY_KEY, historyCSV, runKey } from "./history.js";
import { byId, downloadCSV, language, notify, storageWarning, t } from "./ui.js";

const runs = createHistory();
let selected = [];
let restoreInputs;

// Keep the read and write in one critical section across tabs. On browsers
// without Web Locks, each operation still reloads storage before writing.
async function update(change, signal) {
  let started = false;
  function commit() {
    started = true;
    // Inputs can change between queuing the lock and entering this callback.
    signal?.throwIfAborted();
    return change();
  }
  try {
    if (navigator.locks) {
      return await navigator.locks.request(HISTORY_KEY, { signal }, commit);
    }
  } catch (error) {
    if (started || signal?.aborted) throw error;
    // The browser can deny access to locks along with local storage.
  }
  return commit();
}

export async function remember(input, result, signal) {
  if (!await update(() => runs.add(input, result), signal)) storageWarning();
  if (!byId("history").hidden) renderHistory();
}

async function erase(change) {
  if (!await update(change)) {
    notify(t("無法刪除裝置上的紀錄，請稍後再試。", "Could not delete saved runs. Try again."));
  }
  if (!byId("history").hidden) renderHistory();
}

// Only weather and insulation belong in the chart caption and file name.
export function runLabel({ input: { Tenv_C, Vwind, Tbag } }) {
  const cm = Number((Tbag * 100).toPrecision(14));
  return {
    caption: `${Tenv_C} °C  ·  ${Vwind} m/s  ·  ${t("睡袋", "Bag")} ${cm} cm`,
    filename: `hypothermia-12h_air${Tenv_C}C_wind${Vwind}ms_bag${cm}cm`,
  };
}

function ending({ end }) {
  return end === null ? t("舊版，請重跑", "Rerun inputs") : `12 h → ${end.toFixed(2)} °C`;
}

function detailsFor({ input, end, crossing }) {
  const detail = element("details", "");
  detail.append(element("summary", t("查看參數", "View parameters")));
  const person = [`${+(input.M * 100).toFixed(2)} cm`, `${input.Wkg} kg`,
    `${t("肩寬", "Shoulders")} ${+(input.Wshould * 100).toFixed(2)} cm`, `T₀ ${input.T0} °C`];
  detail.append(element("p", person.join(" · ")));
  detail.append(element("p", `k = ${input.kbag} W/(m·K) · ε = ${input.epsi}`));
  if (end !== null) {
    const when = crossing === null ? t("未達", "Not reached") : `${crossing.toFixed(2)} h`;
    detail.append(element("p", `${t("首次", "First")} ≤ 35 °C · ${when}`));
  }
  return detail;
}

function element(name, text, css) {
  const el = document.createElement(name);
  el.textContent = text;
  if (css) el.className = css;
  return el;
}

function comparisonRow(label, a, b) {
  const row = element("tr", "");
  const name = element("th", label);
  name.scope = "row";
  row.append(name, element("td", a), element("td", b));
  return row;
}

function differences(a, b) {
  const result = compareRuns(a, b);
  if (!result) return [element("p", t("再選一筆紀錄，與 A 比較。", "Choose a second run to compare with A."))];
  const delta = Number(result.delta.toFixed(2));
  const line = element("p", t("12 小時溫差", "12 h difference") + "  ·  B − A");
  line.append(element("strong", `${delta > 0 ? "+" : ""}${delta.toFixed(2)} °C`));
  const table = element("table", "");
  const header = table.createTHead().insertRow();
  for (const text of [t("項目", "Measure"), "A", "B"]) header.append(element("th", text));
  const rows = table.createTBody();
  // Show one guard digit for the endpoints. Compute B − A before rounding.
  rows.append(comparisonRow("12 h (°C)", a.end.toFixed(3), b.end.toFixed(3)));
  for (const key of result.changed) {
    const field = byId("simulation").elements[key];
    const value = run => Number((run.input[key] * Number(field.dataset.scale)).toPrecision(14));
    const label = field.closest("label");
    const name = key === "Tbag" ? t("睡袋厚度", "Insulation") : label.querySelector("[data-en]").textContent;
    const unit = label.querySelector("small")?.textContent.replace(/^\((.*)\)$/, "$1");
    rows.append(comparisonRow(unit ? `${name} (${unit})` : name, value(a), value(b)));
  }
  if (result.changed.length) return [line, table];
  return [line, table, element("p", t("所有輸入值相同。", "All inputs match."))];
}

function bindComparison(choices) {
  const panel = byId("comparison");
  function sync() {
    selected = selected.filter(key => choices.has(key));
    for (const [key, { button }] of choices) {
      const index = selected.indexOf(key);
      button.disabled = index < 0 && selected.length === 2;
      button.setAttribute("aria-pressed", String(index >= 0));
      button.textContent = index < 0 ? t("比較", "Compare") : "✓ " + "AB"[index];
      if (index < 0) button.removeAttribute("aria-label");
      else button.setAttribute("aria-label", t("取消選取 ", "Deselect ") + "AB"[index]);
    }
    panel.hidden = !selected.length;
    const records = selected.map(key => choices.get(key).record);
    byId("differences").replaceChildren(...(records.length ? differences(...records) : []));
  }
  for (const [key, { button }] of choices) {
    button.onclick = () => {
      selected = selected.includes(key) ? selected.filter(id => id !== key) : [...selected, key];
      sync();
      if (selected.length === 2) panel.scrollIntoView({ block: "nearest" });
    };
  }
  byId("cancel-compare").onclick = () => {
    selected = [];
    sync();
    choices.values().next().value?.button.focus();
  };
  sync();
}

export function renderHistory() {
  const history = runs.entries;
  const choices = new Map();
  byId("empty").hidden = history.length > 0;
  document.querySelector(".tools").hidden = !history.length;
  byId("records").replaceChildren(...history.map((record) => {
    const row = element("div", "", "record");
    const values = element("div", "");
    const stamp = new Date(record.id).toLocaleString(language(), { dateStyle: "medium", timeStyle: "short" });
    const status = record.temporary ? t(" · 僅此分頁", " · This tab only") : "";
    const caption = element("p", runLabel(record).caption);
    caption.id = `run-${record.id}`;
    values.append(caption, element("time", stamp + status), detailsFor(record));
    const load = element("button", t("套用", "Load"), "link");
    load.onclick = () => restoreInputs(record.input);
    const remove = element("button", t("刪除", "Delete"), "link danger");
    remove.onclick = () => erase(() => runs.remove(record));
    row.append(values, element("strong", ending(record)), load, remove);
    if (record.end !== null) {
      const button = element("button", "", "compare");
      button.setAttribute("aria-controls", "comparison");
      button.setAttribute("aria-describedby", caption.id);
      choices.set(runKey(record), { button, record });
      row.append(button);
    }
    return row;
  }));
  bindComparison(choices);
}

async function shareSummary() {
  const [latest] = runs.entries;
  if (!latest) return;
  const text = [
    t("熱傳模擬 · 僅供教學", "Heat transfer simulation · Educational use only"),
    `${runLabel(latest).caption}  |  ${ending(latest)}`,
  ].join("\n");
  try {
    if (navigator.share) await navigator.share({ title: "Hypothermia", text });
    else {
      await navigator.clipboard.writeText(text);
      notify(t("已複製摘要。", "Summary copied."));
    }
  } catch (error) {
    if (error.name !== "AbortError") notify(t("分享功能無法使用，請改用 CSV 匯出。", "Sharing unavailable. Try the CSV export."));
  }
}

export function initRecords(restore) {
  restoreInputs = restore;
  window.addEventListener("storage", ({ key }) => {
    if (key === HISTORY_KEY || key === null) {
      if (runs.refresh() && !byId("history").hidden) renderHistory();
    }
  });
  byId("csv").onclick = () => downloadCSV("hypothermia-history.csv", historyCSV(runs.entries));
  byId("share").onclick = shareSummary;
  byId("clear").onclick = () => {
    if (!confirm(t("永久刪除這台裝置上的所有模擬紀錄？", "Delete all simulation history on this device?"))) return;
    erase(() => runs.clear());
  };
}
