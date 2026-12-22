import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { compareRuns, createHistory, historyCSV, readHistory, runKey, writeHistory } from "../static/js/history.js";

const input = {
  M: 1.7, Wkg: 65, Wshould: 0.4, Tbag: 0.05, kbag: 0.06,
  epsi: 0.9, T0: 37, Tenv_C: -3, Vwind: 0,
};
const run = (id) => ({ id, input: { ...input }, end: 33.5, crossing: 6.25 });
const result = { temps: [37, 33.5], t_loss: 6.25 };
const key = "hypoHistory";
const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
let store;

beforeEach(() => {
  store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (name) => store.get(name) ?? null,
      setItem: (name, value) => store.set(name, value),
      removeItem: (name) => store.delete(name),
    },
  });
});

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else delete globalThis.localStorage;
});

test("old entries retain their SI inputs and lose obsolete time and safety labels", () => {
  const id = 1740896723456;
  const old = { id, input, time: "<img>", safe: true, hours: 5 };
  store.set(key, JSON.stringify([old]));
  const expected = [{ id, input, end: null, crossing: null }];
  assert.deepEqual(readHistory(), expected);
  assert.equal(writeHistory(readHistory()), true);
  assert.deepEqual(JSON.parse(store.get(key)), expected);
  assert.deepEqual(readHistory(), expected);
});

test("read and write deduplicate, sort newest first and retain at most 20 runs", () => {
  const entries = Array.from({ length: 24 }, (_, i) => run(i));
  entries.push({ ...run(23), end: 10 });
  const expected = entries.slice(4, 24).reverse();
  store.set(key, JSON.stringify(entries));
  assert.deepEqual(readHistory(), expected);
  assert.equal(writeHistory(entries), true);
  assert.deepEqual(JSON.parse(store.get(key)), expected);
  assert.equal(entries[0].id, 0);
});

test("invalid dates and inputs cannot be restored, stored or exported", () => {
  const invalid = [
    null, 3, false, {}, { ...run(1), input: null },
    ...[-1, 1.5, "1", Number.MAX_SAFE_INTEGER].map(run),
    ...[null, "=BAD()", "0", true, Infinity, {}, -1, 61].map((Vwind) => (
      { ...run(1), input: { ...input, Vwind } }
    )),
  ];
  for (const field of Object.keys(input)) {
    const bad = run(1);
    delete bad.input[field];
    invalid.push(bad);
  }
  store.set(key, JSON.stringify([...invalid, run(2)]));
  assert.deepEqual(readHistory(), [run(2)]);
  assert.equal(writeHistory([...invalid, run(2)]), true);
  assert.deepEqual(JSON.parse(store.get(key)), [run(2)]);
  assert.equal(historyCSV(invalid), historyCSV([]));
});

test("unknown fields are stripped and corrupted results require a rerun", () => {
  const extra = { ...run(1), input: { ...input, text: "=BAD()" }, location: "private" };
  assert.equal(writeHistory([extra]), true);
  assert.deepEqual(JSON.parse(store.get(key)), [run(1)]);
  for (const bad of [{ end: NaN }, { end: "5" }, { crossing: 13 }, { crossing: -1 }]) {
    assert.equal(writeHistory([{ ...run(2), ...bad }]), true);
    assert.deepEqual(readHistory(), [{ id: 2, input, end: null, crossing: null }]);
  }
});

test("CSV has a fixed numeric column order and distinct zero and missing values", () => {
  const noCrossing = { ...run(1), end: 36, crossing: null };
  const zero = { ...run(2), end: 0, crossing: 0 };
  const legacy = { ...run(3), time: "=BAD()", safe: false, hours: 7 };
  const csv = historyCSV([noCrossing, zero, legacy]);
  assert.equal(csv, [
    "epoch_ms,height_m,weight_kg,shoulder_width_m,bag_thickness_m,conductivity_w_mk," +
      "emissivity,initial_c,ambient_c,wind_m_s,temperature_12h_c,first_at_or_below_35c_h",
    "3,1.7,65,0.4,0.05,0.06,0.9,37,-3,0,,",
    "2,1.7,65,0.4,0.05,0.06,0.9,37,-3,0,0,0",
    "1,1.7,65,0.4,0.05,0.06,0.9,37,-3,0,36,",
  ].join("\r\n"));
});

test("empty and corrupt storage are recoverable without deleting other preferences", () => {
  assert.deepEqual(readHistory(), []);
  for (const raw of ["{", "null", "false", "{}"]) {
    store.set(key, raw);
    assert.deepEqual(readHistory(), []);
    assert.equal(store.get(key), raw);
  }
  store.set("language", "en");
  assert.equal(writeHistory([run(1)]), true);
  assert.equal(writeHistory(null), false);
  assert.equal(writeHistory([{}]), false);
  assert.deepEqual(readHistory(), [run(1)]);
  assert.equal(writeHistory([]), true);
  assert.equal(store.has(key), false);
  assert.equal(store.get("language"), "en");
});

test("quota failures or blocked storage never break callers", () => {
  localStorage.setItem = () => { throw new Error("quota exceeded"); };
  assert.equal(writeHistory([run(1)]), false);
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() { throw new Error("blocked"); },
  });
  assert.deepEqual(readHistory(), []);
  assert.equal(writeHistory([run(1)]), false);
  assert.equal(writeHistory([]), false);
  assert.equal(historyCSV([run(1)]).split("\r\n").length, 2);
});

test("stale tabs cannot overwrite new records or resurrect deletions", () => {
  writeHistory([run(1), run(2)]);
  const first = createHistory();
  const second = createHistory();
  assert.equal(first.remove(first.entries[0]), true);
  assert.equal(second.add(input, result), true);
  const [added] = second.entries;
  assert.deepEqual(readHistory(), [added, run(1)]);
  assert.equal(first.remove(first.entries[0]), true);
  assert.deepEqual(readHistory(), [added]);
  assert.equal(first.clear(), true);
  assert.equal(second.add(input, result), true);
  assert.equal(readHistory().length, 1);
});

test("a coarse clock still produces distinct IDs and keeps the latest 20 runs", (t) => {
  t.mock.method(Date, "now", () => 100);
  const history = createHistory();
  for (let i = 0; i < 25; i++) {
    assert.equal(history.add({ ...input, Vwind: i }, result), true);
  }
  assert.deepEqual(history.entries, readHistory());
  assert.deepEqual(history.entries.map(row => row.input.Vwind), Array.from({ length: 20 }, (_, i) => 24 - i));
  assert.equal(historyCSV(history.entries).split("\r\n").length, 21);
});

test("a delayed delete cannot erase a new save with the same timestamp and inputs", (t) => {
  t.mock.method(Date, "now", () => 100);
  const first = createHistory();
  first.add(input, result);
  const second = createHistory();
  const [stale] = second.entries;
  assert.equal(runKey(first.entries[0]), runKey(stale));
  first.remove(first.entries[0]);
  first.add(input, result);
  const [fresh] = first.entries;
  assert.equal(fresh.id, stale.id);
  assert.notEqual(runKey(fresh), runKey(stale));
  assert.equal(second.remove(stale), true);
  assert.deepEqual(readHistory(), [fresh]);
  assert.equal(historyCSV([fresh]), historyCSV([stale]));
});

test("legacy keys distinguish replacement inputs and never match new saves", (t) => {
  t.mock.method(Date, "now", () => 100);
  const old = run(100);
  writeHistory([old]);
  const tab = createHistory();
  const changed = { ...old, input: { ...input, Tbag: 0.08 } };
  writeHistory([changed]);
  tab.remove(tab.entries[0]);
  assert.deepEqual(readHistory(), [changed]);
  tab.clear();
  tab.add(input, result);
  tab.remove(old);
  assert.equal(readHistory().length, 1);
});

test("comparisons follow selection order, ignore metadata and require two current results", () => {
  const a = run(1);
  const b = { ...run(2), end: 36, input: { ...input, M: 1.8, Tbag: 0.08, Vwind: 1 } };
  const changed = ["M", "Tbag", "Vwind"];
  assert.deepEqual(compareRuns(a, b), { delta: 2.5, changed });
  assert.deepEqual(compareRuns(b, a), { delta: -2.5, changed });
  assert.deepEqual(compareRuns(a, { ...run(2), temporary: true }), { delta: 0, changed: [] });
  assert.equal(compareRuns(a), null);
  assert.equal(compareRuns({ ...a, end: null }, b), null);
});

test("quota failures keep local runs exportable across updates without saving them later", (t) => {
  t.mock.method(Date, "now", () => 100);
  const history = createHistory();
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw new Error("quota exceeded"); };
  assert.equal(history.add(input, result), false);
  const [local] = history.entries;
  assert.equal(local.temporary, true);
  localStorage.setItem = write;
  writeHistory([run(100)]);
  history.refresh();
  assert.equal(history.entries.length, 2);
  assert.equal(historyCSV(history.entries).split("\r\n").length, 3);
  assert.equal(history.add({ ...input, Vwind: 10 }, result), true);
  assert.equal(history.entries.length, 3);
  assert.equal(readHistory().length, 2);
  assert.equal(history.remove(local), true);
  assert.deepEqual(history.entries, readHistory());
});

test("storage failures preserve prior saves and keep failed deletions visible", () => {
  writeHistory([run(1)]);
  const history = createHistory();
  localStorage.removeItem = () => { throw new Error("storage disabled"); };
  assert.equal(history.remove(history.entries[0]), false);
  assert.equal(history.clear(), false);
  assert.deepEqual(history.entries, [run(1)]);
  const raw = store.get(key);
  localStorage.getItem = () => { throw new Error("read blocked"); };
  assert.equal(history.add(input, result), false);
  assert.equal(history.entries.length, 2);
  assert.equal(history.remove(history.entries[1]), false);
  assert.equal(history.clear(), false);
  assert.equal(store.get(key), raw);
});
