export const HISTORY_KEY = "hypoHistory";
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
  const { end, crossing, uid } = record;
  const row = { id, input };
  if (typeof uid === "string" && /^[a-f0-9]{32}$/.test(uid)) row.uid = uid;
  const validTime = crossing === null || (Number.isFinite(crossing) && crossing >= 0 && crossing <= 12);
  if ("safe" in record || "hours" in record || !Number.isFinite(end) || !validTime) {
    return { ...row, end: null, crossing: null };
  }
  return { ...row, end, crossing };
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

// A read failure must not turn a temporarily inaccessible history into an
// empty snapshot that can overwrite the original records on the next write.
export function readHistory(unavailable = []) {
  let raw;
  try {
    raw = localStorage.getItem(HISTORY_KEY);
  } catch {
    return unavailable;
  }
  try {
    return normalize(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeHistory(entries) {
  try {
    if (!Array.isArray(entries)) return false;
    if (entries.length === 0) {
      localStorage.removeItem(HISTORY_KEY);
    } else {
      const rows = normalize(entries);
      if (!rows.length) return false;
      localStorage.setItem(HISTORY_KEY, JSON.stringify(rows));
    }
    return true;
  } catch {
    // Storage can be blocked by browser policy or full. Keep the caller's data.
    return false;
  }
}

// Keep the legacy epoch format, but always advance past the newest retained
// run. A low-precision clock can repeat even after the oldest row is evicted.
function nextId(entries) {
  return Math.max(Date.now(), ...entries.map(row => row.id + 1));
}

// A timestamp can be reused after deletion. Keep the original epoch for
// exports and ordering, but identify each save independently across tabs.
export function runKey({ uid, id, input, end, crossing, temporary }) {
  if (temporary) return uid;
  return uid ? `${id}:${uid}` : JSON.stringify([id, input, end, crossing]);
}

export function compareRuns(a, b) {
  if (!Number.isFinite(a?.end) || !Number.isFinite(b?.end)) return null;
  const changed = fields.map(([key]) => key).filter(key => a.input[key] !== b.input[key]);
  return { delta: b.end - a.end, changed };
}

export function createHistory() {
  let saved = readHistory();
  let temporary = [];

  function refresh() {
    const latest = readHistory(null);
    if (!latest) return false;
    saved = latest;
    // Another tab may have claimed a timestamp used only on this page.
    for (const row of [...temporary].reverse()) {
      if (saved.some(other => other.id === row.id)) row.id = nextId([...saved, ...temporary]);
    }
    return true;
  }

  function commit(entries) {
    if (!writeHistory(entries)) return false;
    saved = normalize(entries);
    return true;
  }

  return {
    refresh,
    get entries() {
      return [...saved, ...temporary].sort((a, b) => b.id - a.id).slice(0, LIMIT);
    },
    add(input, result) {
      const available = refresh();
      const id = nextId([...saved, ...temporary]);
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const uid = Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
      const entry = { id, uid, input, end: result.temps.at(-1), crossing: result.t_loss };
      if (available && commit([entry, ...saved])) return true;
      // Page-only records stay exportable but never leak into a later write.
      temporary = [{ ...entry, temporary: true }, ...temporary].slice(0, LIMIT);
      return false;
    },
    remove(record) {
      if (record.temporary) {
        temporary = temporary.filter(row => row !== record);
        return true;
      }
      if (!refresh()) return false;
      const key = runKey(record);
      const remaining = saved.filter(row => runKey(row) !== key);
      return remaining.length === saved.length || commit(remaining);
    },
    clear() {
      const available = refresh();
      if (saved.length && (!available || !commit([]))) return false;
      temporary = [];
      return true;
    },
  };
}

export function historyCSV(entries) {
  const header = ["epoch_ms", ...fields.map(([, name]) => name), "temperature_12h_c", "first_at_or_below_35c_h"];
  const rows = normalize(entries).map(({ id, input, end, crossing }) => [
    id, ...fields.map(([key]) => input[key]), end, crossing,
  ]);
  // All cells are fixed names, numbers or null. Null is exported as an empty cell.
  return [header, ...rows].map((row) => row.join(",")).join("\r\n");
}
