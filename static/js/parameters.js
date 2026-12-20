import { byId, notify, readSetting, saveSetting, storageWarning, t, validate } from "./ui.js";

const form = byId("simulation");
const preferences = byId("preferences");
const bodyFields = ["M", "Wkg", "Wshould"];
const colors = ["--bg-start", "--bg-end", "--primary"];

export function readInputs() {
  return Object.fromEntries([...form.querySelectorAll("input")].map((el) =>
    [el.name, el.valueAsNumber / Number(el.dataset.scale)]
  ));
}

function setField(el, value) {
  el.value = Number(value.toPrecision(14));
  el.removeAttribute("aria-invalid");
}

export function applyInputs(input) {
  for (const [key, value] of Object.entries(input)) {
    const el = form.elements[key];
    setField(el, value * Number(el.dataset.scale));
  }
  syncBag();
}

function updateDimension() {
  const cm = form.elements.Tbag.valueAsNumber;
  byId("dimension").textContent = Number.isFinite(cm) && form.elements.Tbag.validity.valid
    ? `${+cm.toFixed(3)} cm` : "— cm";
}

const options = [...byId("choices").querySelectorAll("button")];
function syncBag() {
  const value = String(form.elements.Tbag.valueAsNumber);
  const selected = options.find((button) => button.dataset.cm === value) || options.at(-1);
  selectBag(selected);
}

function selectBag(selected) {
  const cm = selected.dataset.cm;
  for (const button of options) button.setAttribute("aria-pressed", String(button === selected));
  byId("custom").hidden = Boolean(cm);
  if (cm) setField(form.elements.Tbag, Number(cm));
  updateDimension();
}

// Keep previous installations' height in cm and shoulder width in m.
function loadPreferences() {
  const profile = readSetting("hypoPersonal");
  for (const name of bodyFields) {
    if (!["number", "string"].includes(typeof profile?.[name])) continue;
    const value = Number(profile?.[name]) * (name === "Wshould" ? 100 : 1);
    const el = preferences.elements[name];
    if (value >= Number(el.min) && value <= Number(el.max)) setField(el, value);
  }
  const theme = readSetting("hypoTheme");
  for (const name of colors) {
    const value = theme?.[name];
    if (typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value)) preferences.elements[name].value = value;
  }
  applyPreferences(false);
}

function applyPreferences(save) {
  const theme = {};
  const profile = {};
  const style = document.documentElement.style;
  for (const name of colors) {
    theme[name] = preferences.elements[name].value;
    style.setProperty(name, theme[name]);
  }
  // Keep button labels and links legible even with a very light accent.
  const luminance = theme["--primary"].slice(1).match(/../g).reduce((sum, pair, i) => {
    const v = parseInt(pair, 16) / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  }, 0);
  style.setProperty("--on-primary", luminance > 0.179 ? "#000" : "#fff");
  style.setProperty("--accent", luminance > 0.17 ? "#164734" : theme["--primary"]);
  for (const name of bodyFields) {
    const value = preferences.elements[name].valueAsNumber;
    profile[name] = name === "Wshould" ? value / 100 : value;
    setField(form.elements[name], value);
  }
  if (!save) return;
  if (!saveSetting("hypoPersonal", profile) || !saveSetting("hypoTheme", theme)) storageWarning();
  else notify(t("已套用設定。", "Preferences applied."));
}

export function initParameters(onEdit) {
  loadPreferences();
  syncBag();
  for (const fold of form.querySelectorAll(".fold")) {
    fold.onclick = () => fold.setAttribute("aria-expanded", String(fold.getAttribute("aria-expanded") !== "true"));
  }
  for (const button of options) {
    button.onclick = () => {
      selectBag(button);
      if (!button.dataset.cm) form.elements.Tbag.focus();
      onEdit();
    };
  }
  form.addEventListener("input", ({ target }) => {
    target.removeAttribute("aria-invalid");
    if (target.name === "Tbag") updateDimension();
    onEdit();
  });
  preferences.oninput = ({ target }) => target.removeAttribute("aria-invalid");
  preferences.onsubmit = (event) => {
    event.preventDefault();
    if (!validate(preferences)) return;
    applyPreferences(true);
    onEdit();
  };
  byId("reset-preferences").onclick = () => {
    preferences.reset();
    for (const el of preferences.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
    applyPreferences(true);
    onEdit();
  };
}
