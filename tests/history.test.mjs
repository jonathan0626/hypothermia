import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { historyCSV, readHistory, writeHistory } from "../static/js/history.js";

const input = {
  M: 1.7, Wkg: 65, Wshould: 0.4, Tbag: 0.05, kbag: 0.06,
  epsi: 0.9, T0: 37, Tenv_C: -3, Vwind: 0,
};
const run = (id) => ({ id, input: { ...input }, end: 33.5, crossing: 6.25 });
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
