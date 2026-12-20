const KEY = "hypoHistory";
const LIMIT = 20;

// Keep the storage format in SI units regardless of the current form language.
// Bounds match thermal.model.INPUTS so every retained scenario can be rerun.
const fields = [
  ["M", "height_m", 1, 2.5],
  ["Wkg", "weight_kg", 30, 250],
  ["Wshould", "shoulder_width_m", 0.2, 0.8],
  ["Tbag", "bag_thickness_m", 0.001, 0.5],
  ["kbag", "conductivity_w_mk", 0.01, 0.5],
  ["epsi", "emissivity", 0.7, 1],
  ["T0", "initial_c", 30, 42],
  ["Tenv_C", "ambient_c", -60, 50],
  ["Vwind", "wind_m_s", 0, 60],
];

function normalizeEntry(record) {
  const id = record?.id;
  if (!Number.isSafeInteger(id) || id < 0 || !Number.isFinite(new Date(id).getTime())) return null;

  const input = {};
  for (const [key, , min, max] of fields) {
    const value = record.input?.[key];
    if (!Number.isFinite(value) || value < min || value > max) return null;
    input[key] = value;
  }

  // Legacy entries stored "safe" and "hours" from the old model. Their inputs
  // remain useful, but they need a fresh simulation before showing results.
  const { end, crossing } = record;
  const validTime = crossing === null || (Number.isFinite(crossing) && crossing >= 0 && crossing <= 12);
  if ("safe" in record || "hours" in record || !Number.isFinite(end) || !validTime) {
    return { id, input, end: null, crossing: null };
  }
  return { id, input, end, crossing };
}

function normalize(entries) {
  if (!Array.isArray(entries)) return [];
  const byId = new Map();
  for (const record of entries) {
    const entry = normalizeEntry(record);
    if (entry && !byId.has(entry.id)) byId.set(entry.id, entry);
  }
  return [...byId.values()].sort((a, b) => b.id - a.id).slice(0, LIMIT);
}

export function readHistory() {
  try {
    return normalize(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return [];
  }
}

export function writeHistory(entries) {
  try {
    if (!Array.isArray(entries)) return false;
    if (entries.length === 0) {
      localStorage.removeItem(KEY);
    } else {
      const rows = normalize(entries);
      if (!rows.length) return false;
      localStorage.setItem(KEY, JSON.stringify(rows));
    }
    return true;
  } catch {
    // Storage can be blocked by browser policy or full. Keep the caller's data.
    return false;
  }
}

export function historyCSV(entries) {
  const header = ["epoch_ms", ...fields.map(([, name]) => name), "temperature_12h_c", "first_at_or_below_35c_h"];
  const rows = normalize(entries).map(({ id, input, end, crossing }) => [
    id, ...fields.map(([key]) => input[key]), end, crossing,
  ]);
  // All cells are fixed names, numbers or null. Null is exported as an empty cell.
  return [header, ...rows].map((row) => row.join(",")).join("\r\n");
}
