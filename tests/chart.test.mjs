import test from "node:test";
import assert from "node:assert/strict";
import { chartGeometry } from "../static/js/chart.js";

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
