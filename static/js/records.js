import { createHistory, HISTORY_KEY, historyCSV } from "./history.js";
import { byId, downloadCSV, language, notify, storageWarning, t } from "./ui.js";

const runs = createHistory();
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

function summary({ input }) {
  return `${input.Tenv_C} °C  ·  ${input.Vwind} m/s  ·  ${t("睡袋", "Bag")} ${+(input.Tbag * 100).toFixed(3)} cm`;
}

function ending({ end }) {
  return end === null ? t("舊版輸入", "Legacy inputs") : `12 h → ${end.toFixed(2)} °C`;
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

export function renderHistory() {
  const history = runs.entries;
  byId("empty").hidden = history.length > 0;
  document.querySelector(".tools").hidden = !history.length;
  byId("records").replaceChildren(...history.map((record) => {
    const row = element("div", "", "record");
    const values = element("div", "");
    const stamp = new Date(record.id).toLocaleString(language(), { dateStyle: "medium", timeStyle: "short" });
    const status = record.temporary ? t(" · 僅此分頁", " · This tab only") : "";
    values.append(element("p", summary(record)), element("time", stamp + status), detailsFor(record));
    const load = element("button", t("套用", "Load"), "link");
    load.onclick = () => restoreInputs(record.input);
    const remove = element("button", t("刪除", "Delete"), "link danger");
    remove.onclick = () => erase(() => runs.remove(record));
    row.append(values, element("strong", ending(record)), load, remove);
    return row;
  }));
}

async function shareSummary() {
  const [latest] = runs.entries;
  if (!latest) return;
  const text = [
    t("熱傳模擬 · 僅供教學", "Heat transfer simulation · Educational use only"),
    `${summary(latest)}  |  ${ending(latest)}`,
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
