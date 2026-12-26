import { byId, language, notify, post, t } from "./ui.js";

const { Tenv_C: air, Vwind: wind } = byId("simulation").elements;
const locate = byId("locate");
let source = "sample";
let observation;
let pendingLookup;

export function conditions() {
  return { source, observation, air: air.valueAsNumber, wind: wind.valueAsNumber };
}

export function displayConditions(values) {
  const demo = values.source === "sample";
  const name = demo ? t("合歡山", "Hehuanshan") : t("手動輸入", "Manual");
  byId("place").textContent = values.observation?.station ?? name;
  byId("sample").hidden = !demo;
  byId("temperature").textContent = `${Number.isFinite(values.air) ? values.air : "—"} °C`;
  byId("wind").textContent = `${Number.isFinite(values.wind) ? values.wind : "—"} m/s`;
  const detail = byId("station");
  detail.hidden = !observation;
  if (observation) {
    const when = new Date(observation.observed_at).toLocaleString(language(), { dateStyle: "short", timeStyle: "short" });
    detail.textContent = `CWA · ${observation.station} · ${observation.distance_km} km · ${when}`;
  }
}

export function cancelWeather() {
  pendingLookup?.abort();
  pendingLookup = null;
  if (locate) locate.disabled = false;
}

export function manualWeather() {
  cancelWeather();
  source = "manual";
  observation = null;
}

function weatherFailure(code) {
  if (code === "unconfigured") return t("尚未設定氣象署服務，請手動輸入氣溫與風速。", "Weather service not configured. Enter air temperature and wind manually.");
  if (code === "no_station") return t("附近沒有近期的有效觀測，請手動輸入。", "No recent observations nearby. Enter conditions manually.");
  if (code === "location") return t("無法取得定位，請確認權限或手動輸入。", "Location unavailable. Check permissions or enter conditions manually.");
  return t("暫時無法取得天氣，已保留原有設定。", "Weather unavailable. Your inputs have been kept.");
}

export function initWeather(onEdit) {
  for (const input of [air, wind]) input.addEventListener("input", manualWeather);
  if (!locate) return; // The static edition has manual controls only.
  window.addEventListener("pagehide", cancelWeather);
  locate.onclick = async () => {
    if (document.body.dataset.weather !== "on") return notify(weatherFailure("unconfigured"));
    if (!navigator.geolocation) return notify(weatherFailure("location"));
    pendingLookup = new AbortController();
    const { signal } = pendingLookup;
    locate.disabled = true;
    try {
      const { coords } = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error("location")), { timeout: 8000 })
      );
      // The browser can finish asking for permission after the user has moved on.
      if (signal.aborted) return;
      const station = await post("/api/weather", { lat: coords.latitude, lon: coords.longitude }, signal);
      if (signal.aborted) return;
      air.value = station.temperature_c;
      wind.value = station.wind_ms;
      for (const field of [air, wind]) field.removeAttribute("aria-invalid");
      source = "station";
      observation = station;
      onEdit();
    } catch (error) {
      if (!signal.aborted) notify(weatherFailure(error.message));
    } finally {
      if (pendingLookup?.signal === signal) {
        pendingLookup = null;
        locate.disabled = false;
      }
    }
  };
}
