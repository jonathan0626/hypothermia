import test from "node:test";
import assert from "node:assert/strict";
import { chartGeometry, drawChart } from "../static/js/chart.js";

const times = Array.from({ length: 13 }, (_, i) => i);
const run = (fn) => ({ times, temps: times.map(fn), reference_c: 35 });
const cooling = run((h) => 30 + 7 * Math.exp(-h / 4));

test("time and temperature share the same linear scales at every viewport size", () => {
  for (const [width, height] of [[250, 270], [720, 320], [1100, 380]]) {
    const { left, right, top, bottom, points, referenceY, ticks } = chartGeometry(cooling, width, height);
    assert.equal(points[0].x, left);
    assert.equal(points.at(-1).x, right);
    assert.ok(left > 0 && right < width && top > 0 && bottom < height);
    const unit = (referenceY - points[0].y) / (cooling.temps[0] - cooling.reference_c);
    for (const { x, y, hour } of points) {
      assert.ok(Math.abs(x - left - (right - left) * hour / 12) < 1e-9);
      assert.ok(Math.abs(y - referenceY - (cooling.reference_c - cooling.temps[hour]) * unit) < 1e-9);
    }
    for (const { y, value } of ticks) {
      assert.ok(Math.abs(y - referenceY - (cooling.reference_c - value) * unit) < 1e-9);
    }
  }
});

test("the pointer snaps to the nearest hour and clamps to both ends", () => {
  const { points, indexAt } = chartGeometry(cooling, 314, 270);
  assert.equal(indexAt(-100), 0);
  assert.equal(indexAt(500), 12);
  for (const { x, hour } of points) {
    assert.equal(indexAt(x), hour);
    if (!hour) continue;
    const midpoint = (x + points[hour - 1].x) / 2;
    assert.equal(indexAt(midpoint - 0.1), hour - 1);
    assert.equal(indexAt(midpoint + 0.1), hour);
  }
});

test("flat and extreme runs retain readable ticks, reference and space for endpoint captions", () => {
  for (const sample of [
    run(() => 35), run(() => 37), run((h) => 35 + h * 1e-9),
    run((h) => h ? -59.7 : 37), run((h) => 36 + 4 * h),
  ]) {
    const { top, bottom, points, ticks, referenceY } = chartGeometry(sample, 270, 270);
    assert.ok(ticks.length >= 2);
    for (const [i, { y }] of ticks.entries()) {
      assert.ok(y >= top && y <= bottom);
      if (i) assert.ok(ticks[i - 1].y - y >= 35.99);
    }
    for (const y of [...points.map((point) => point.y), referenceY]) {
      assert.ok(y >= top + 21 && y <= bottom - 21);
    }
  }
});

test("Bézier controls cannot overshoot the measured samples, even at plateaus or reversals", () => {
  for (const sample of [cooling, run((h) => [37, 34.2, 34.2, 34, 38][h % 5])]) {
    const { path, points } = chartGeometry(sample, 700, 320);
    const [start, ...segments] = path.split(" C ");
    assert.equal(start, `M ${points[0].x} ${points[0].y}`);
    assert.equal(segments.length, 12);
    for (const [i, segment] of segments.entries()) {
      const [x1, y1, x2, y2, x, y] = segment.split(" ").map(Number);
      assert.equal(x, points[i + 1].x);
      assert.equal(y, points[i + 1].y);
      assert.ok(points[i].x < x1 && x1 < x2 && x2 < x);
      const low = Math.min(points[i].y, y), high = Math.max(points[i].y, y);
      assert.ok(y1 >= low && y1 <= high && y2 >= low && y2 <= high);
    }
  }
});

test("compact and full plots reserve the time marker and never crowd the hour labels", () => {
  for (const [width, height] of [[210, 220], [250, 220], [340, 220], [460, 260], [780, 300]]) {
    for (const result of [cooling, run(() => 35), run((h) => h ? -59.7 : 37)]) {
      const { hours, points, top, bottom, ticks } = chartGeometry(result, width, height);
      assert.equal(hours[0].hour, 0);
      assert.equal(hours.at(-1).hour, 12);
      for (const [i, tick] of hours.entries()) {
        if (i) assert.ok(tick.x - hours[i - 1].x >= 42);
      }
      assert.ok(ticks.length >= 2);
      for (const { x, y } of points) {
        assert.ok(x - 17 >= 0 && x + 17 <= width);
        assert.ok(y - 22 >= top - 1e-8 && y + 22 <= bottom + 1e-8);
      }
      assert.ok(bottom + 28 < height);
    }
  }
});

// Minimal SVG host so pointer and keyboard behavior runs in the Node test suite.
function fixture(t) {
  class Node extends EventTarget {
    attrs = {};
    children = [];
    style = {};
    viewBox = { baseVal: {} };
    setAttribute(name, value) {
      this.attrs[name] = String(value);
      if (name === "viewBox") {
        const [, , width, height] = value.split(" ").map(Number);
        this.viewBox.baseVal = { width, height };
      }
    }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    getBoundingClientRect() { return { left: 20, width: this.viewBox.baseVal.width / 2 }; }
    setPointerCapture(id) { this.capture = id; }
    remove() { this.removed = true; }
  }

  let resize;
  globalThis.document = { createElementNS: () => new Node() };
  globalThis.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() { resize = null; }
  };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.ResizeObserver;
  });
  const host = Object.assign(new Node(), { clientWidth: 280, clientHeight: 220 });
  const chart = drawChart(host, cooling, "zh-TW");
  const svg = host.children[0];
  const dispatch = (type, data) => svg.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), data));
  return {
    chart, svg, dispatch, resize: (width) => { host.clientWidth = width; resize(); },
    hour: () => Number(svg.attrs["aria-valuenow"]),
    touch: (type, x, y, id = 1) => dispatch(type, {
      clientX: x, clientY: y, pointerType: "touch", pointerId: id, isPrimary: id === 1, button: 0,
    }),
  };
}

test("horizontal drags track one pointer beyond the edges without hijacking vertical scroll", (t) => {
  const { svg, touch, hour } = fixture(t);
  assert.match(svg.style.touchAction, /pan-y/);
  touch("pointerdown", 25, 10);
  assert.equal(svg.capture, 1);
  touch("pointermove", 26, 40);
  touch("pointerup", 120, 90);
  assert.equal(hour(), 6);
  touch("pointerdown", 75, 50);
  touch("pointermove", -10, 55);
  assert.equal(hour(), 0);
  touch("pointermove", 170, 55, 2);
  assert.equal(hour(), 0);
  touch("pointermove", 170, 55);
  assert.equal(hour(), 12);
  touch("pointercancel", 170, 55);
  touch("pointermove", 0, 55);
  assert.equal(hour(), 12);
  touch("pointerdown", 25, 55);
  touch("pointerup", 25, 55);
  assert.equal(hour(), 0);
  assert.match(svg.attrs["aria-valuetext"], /0 小時.*37\.00 °C/);
});

test("a resized plot keeps the selected hour, scaled pointer coordinates and keyboard navigation", (t) => {
  const { chart, svg, dispatch, hour, resize } = fixture(t);
  const press = (key) => dispatch("keydown", { key });
  assert.equal(press("PageDown"), false);
  assert.equal(hour(), 3);
  resize(690);
  assert.equal(hour(), 3);
  dispatch("pointermove", { pointerType: "mouse", clientX: 310, buttons: 0 });
  assert.equal(hour(), 10);
  press("End");
  press("ArrowRight");
  assert.equal(hour(), 12);
  press("ArrowLeft");
  assert.equal(hour(), 11);
  press("Home");
  assert.equal(hour(), 0);
  assert.equal(press("Tab"), true);
  chart.destroy();
  assert.ok(svg.removed);
});
