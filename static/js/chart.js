const NS = "http://www.w3.org/2000/svg";
const PANEL = "#0a2422";
const MINT = "#68efd0";
const AMBER = "#ffc783";
const TEXT = "#e8f7f3";
const MUTED = "#afcac5";
let chartCount = 0;

const copy = {
  "zh-TW": {
    label: "模型溫度，使用方向鍵逐小時讀取",
    reference: "參考線",
    title: "12 小時溫度模擬",
    note: "教學模型示意，非醫療用途",
    hour: "小時",
  },
  en: {
    label: "Simulated temperature. Use the arrow keys to read hourly values.",
    reference: "reference",
    title: "12-hour temperature model",
    note: "Educational model · Not for medical use",
    hour: "h",
  },
};

// Monotone cubic interpolation keeps each segment within its hourly readings.
// The hourly spacing is uniform, so tangents are measured in pixels per hour.
function curve(points) {
  const slopes = points.slice(1).map(({ y }, i) => y - points[i].y);
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === slopes.length) return slopes[i - 1];
    const a = slopes[i - 1], b = slopes[i];
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = (b.x - a.x) / 3;
    path += ` C ${a.x + dx} ${a.y + tangents[i - 1] / 3}`;
    path += ` ${b.x - dx} ${b.y - tangents[i] / 3} ${b.x} ${b.y}`;
  }
  return path;
}

export function chartGeometry({ times, temps, reference_c }, width, height) {
  const top = 48, bottom = height - 32;
  const min = Math.min(...temps, reference_c), max = Math.max(...temps, reference_c);
  // Reserve room for endpoint captions and avoid magnifying tiny fluctuations.
  const center = (min + max) / 2;
  const span = Math.max(1, max - min);
  const unit = (bottom - top - 44) / span;
  const y = (value) => (top + bottom) / 2 + (center - value) * unit;
  const target = 36 / unit;
  const power = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power >= target) * power;
  const ticks = [];
  const radius = span / 2 + 16 / unit;
  for (let i = Math.ceil((center - radius) / step); i * step <= center + radius; i++) {
    const value = Number((i * step).toFixed(2));
    ticks.push({ value, y: y(value) });
  }
  const left = 12 + Math.max(3, ...ticks.map(({ value }) => String(value).length)) * 7;
  const right = width - 15;
  const dx = (right - left) / (times.length - 1);
  const points = times.map((hour, i) => ({ x: left + i * dx, y: y(temps[i]), hour }));
  const indexAt = (x) => Math.max(0, Math.min(points.length - 1, Math.round((x - left) / dx)));
  return { top, bottom, left, right, ticks, points, path: curve(points), referenceY: y(reference_c), indexAt };
}

function element(name, attrs = {}, text) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function paint(svg, geometry, result, words, gradientId, width, height) {
  const { left, right, top, bottom, points, ticks, path, referenceY } = geometry;
  const label = (x, y, text, attrs) => element("text", { x, y, fill: MUTED, ...attrs }, text);
  const line = (x1, y1, x2, y2, stroke, dash) =>
    element("line", { x1, y1, x2, y2, stroke, "stroke-dasharray": dash });

  const gradient = element("linearGradient", { id: gradientId, x1: 0, y1: 0, x2: 0, y2: 1 });
  gradient.append(
    element("stop", { offset: 0, "stop-color": MINT, "stop-opacity": 0.34 }),
    element("stop", { offset: 1, "stop-color": MINT, "stop-opacity": 0.015 }),
  );
  const defs = element("defs");
  defs.append(gradient);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren(defs, element("rect", { width, height, fill: PANEL }));

  const readout = label(22, 20, "", { fill: TEXT, "font-weight": 600, "font-size": 15 });
  const reference = `${result.reference_c} °C`;
  const showLabel = width >= 310;
  const keyX = width - (showLabel ? 122 : 64);
  svg.append(
    element("circle", { cx: 9, cy: 15, r: 4, fill: MINT }),
    readout,
    line(keyX, 15, keyX + 20, 15, AMBER, "5 3"),
    label(width - 3, 19, showLabel ? `${reference} ${words.reference}` : reference,
      { "text-anchor": "end", fill: AMBER }),
    label(left - 10, top - 6, "°C", { "text-anchor": "end" }),
  );

  for (const tick of ticks) {
    svg.append(
      label(left - 10, tick.y + 4, tick.value, { "text-anchor": "end" }),
      line(left, tick.y, right, tick.y, "#395653", "3 4"),
    );
  }
  for (const { x, hour } of points) {
    if (hour % 3 !== 0) continue;
    svg.append(
      line(x, top, x, bottom, "#365350", "2 4"),
      label(x, bottom + 23, `${hour}h`, { "text-anchor": "middle" }),
    );
  }
  svg.append(
    element("path", { d: `M${left} ${top} V${bottom} H${right}`, fill: "none", stroke: "#66837e" }),
    element("path", { d: `${path} V${bottom} H${left} Z`, fill: `url(#${gradientId})` }),
    line(left, referenceY, right, referenceY, AMBER, "5 5"),
    element("path", { d: path, stroke: MINT, "stroke-width": 2.8, fill: "none" }),
  );

  const cursor = element("g");
  const cursorLine = line(0, top, 0, bottom, "#a0f8e6", "none");
  const marker = element("g");
  marker.append(
    element("circle", { r: 11, fill: MINT, opacity: 0.18 }),
    element("circle", { r: 5, fill: PANEL, stroke: MINT, "stroke-width": 3 }),
  );
  cursor.append(cursorLine, marker);
  svg.append(cursor);
  for (const i of [0, points.length - 1]) {
    const { x, y } = points[i];
    const below = y > points[i ? 0 : points.length - 1].y;
    svg.append(
      element("circle", { cx: x, cy: y, r: 3, fill: MINT }),
      label(x, y + (below ? 20 : -11), `${result.temps[i].toFixed(1)}°`, {
        fill: TEXT, "font-weight": 600, "text-anchor": i ? "end" : "start",
        "paint-order": "stroke", stroke: PANEL, "stroke-width": 4,
      }),
    );
  }

  return (i) => {
    const { x, y, hour } = points[i];
    cursor.setAttribute("transform", `translate(${x} 0)`);
    marker.setAttribute("transform", `translate(0 ${y})`);
    readout.textContent = `${hour} ${words.hour}  ·  ${result.temps[i].toFixed(2)} °C`;
    svg.setAttribute("aria-valuenow", hour);
    svg.setAttribute("aria-valuetext", readout.textContent);
  };
}

async function savePng(svg, words) {
  // Keep the current cursor and layout. All artwork and fonts are local.
  const { width, height } = svg.viewBox.baseVal;
  const w = width + 36, h = height + 96;
  const frame = element("svg", {
    width: w * 2, height: h * 2, viewBox: `0 0 ${w} ${h}`,
    "font-family": svg.getAttribute("font-family"),
  });
  const plot = svg.cloneNode(true);
  plot.setAttribute("x", 18);
  plot.setAttribute("y", 54);
  frame.append(
    element("rect", { width: w, height: h, fill: PANEL }),
    element("text", { x: 20, y: 32, fill: TEXT, "font-size": 18, "font-weight": 600 }, words.title),
    plot,
    element("text", { x: 20, y: h - 16, fill: MUTED, "font-size": 12 }, words.note),
  );
  const source = new XMLSerializer().serializeToString(frame);
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = w * 2;
    canvas.height = h * 2;
    canvas.getContext("2d").drawImage(image, 0, 0);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("PNG encoding failed");
    const link = document.createElement("a");
    link.download = "hypothermia-12h.png";
    link.href = URL.createObjectURL(png);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function drawChart(container, result, lang) {
  const words = copy[lang] ?? copy.en;
  const gradientId = `temperature-area-${++chartCount}`;
  const last = result.times.length - 1;
  const svg = element("svg", {
    role: "slider", tabindex: 0, "aria-label": words.label,
    "aria-valuemin": result.times[0], "aria-valuemax": result.times[last],
    "font-family": "system-ui, 'PingFang TC', 'Microsoft JhengHei', sans-serif",
    "font-size": 12, display: "block",
  });
  Object.assign(svg.style, {
    touchAction: "pan-y", userSelect: "none", cursor: "crosshair", fontVariantNumeric: "tabular-nums",
  });
  container.replaceChildren(svg);
  let current = Math.round(last / 2);
  let geometry, update;

  function resize() {
    const width = container.clientWidth, height = container.clientHeight;
    if (!width || !height) return;
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    geometry = chartGeometry(result, width, height);
    update = paint(svg, geometry, result, words, gradientId, width, height);
    update(current);
  }

  function select(index) {
    if (!update || index === current) return;
    current = index;
    update(current);
  }
  function point(event) {
    if (!geometry) return;
    const bounds = svg.getBoundingClientRect();
    select(geometry.indexAt((event.clientX - bounds.left) * svg.viewBox.baseVal.width / bounds.width));
  }
  svg.addEventListener("pointerdown", point);
  svg.addEventListener("pointermove", point);
  svg.addEventListener("keydown", (event) => {
    const keys = {
      ArrowRight: current + 1, ArrowUp: current + 1, ArrowLeft: current - 1, ArrowDown: current - 1,
      PageUp: current + 3, PageDown: current - 3, Home: 0, End: last,
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    select(Math.max(0, Math.min(last, keys[event.key])));
  });
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();
  return {
    destroy() {
      observer.disconnect();
      svg.remove();
    },
    download: () => savePng(svg, words),
  };
}
