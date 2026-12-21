export const byId = (id) => document.getElementById(id);

export function readSetting(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function saveSetting(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const labels = [...document.querySelectorAll("[data-en]")].map((el) => [el, el.textContent]);
export const language = () => document.documentElement.lang;
export const t = (zh, en) => language() === "en" ? en : zh;

export function translate(lang) {
  document.documentElement.lang = lang === "en" ? "en" : "zh-TW";
  byId("language").value = language();
  for (const [el, zh] of labels) el.textContent = t(zh, el.dataset.en);
}

let timer;
export function notify(message) {
  const toast = byId("toast");
  clearTimeout(timer);
  toast.textContent = message;
  toast.hidden = false;
  timer = setTimeout(() => { toast.hidden = true; }, 4500);
}

export function storageWarning() {
  notify(t("無法寫入裝置，變更僅在此頁面有效。", "Storage unavailable. Changes will last for this page only."));
}

export function downloadCSV(filename, csv) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function post(path, input, signal) {
  const timeout = AbortSignal.timeout(12000);
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

export function validate(form) {
  const bad = form.querySelector("input:invalid");
  if (!bad) return true;
  const section = bad.closest("details");
  if (section) section.open = true;
  bad.closest("section")?.querySelector(".fold")?.setAttribute("aria-expanded", "true");
  bad.setAttribute("aria-invalid", "true");
  bad.focus();
  const label = bad.labels[0].firstElementChild.textContent.trim();
  const range = `${bad.min}–${bad.max}`;
  notify(t(`${label}請輸入 ${range} 之間的數值。`, `${label} must be between ${range}.`));
  return false;
}
