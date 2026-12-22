const NS = "http://www.w3.org/2000/svg";
const PANEL = "#ffffff";
const PINE = "#176052";
const REFERENCE = "#b44a18";
const TEXT = "#173d35";
const MUTED = "#526b64";
let chartCount = 0;

const copy = {
  "zh-TW": {
    label: "模擬溫度，可左右滑動或用方向鍵逐小時讀取",
    reference: "參考線",
    title: "12 小時溫度模擬",
    note: "教學模型示意，非醫療用途",
    hour: "小時",
  },
  en: {
    label: "Simulated temperature. Drag horizontally or use the arrow keys to read hourly values.",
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
  const top = height < 245 ? 36 : 44, bottom = height - 32;
  const min = Math.min(...temps, reference_c), max = Math.max(...temps, reference_c);
  // Reserve room for endpoint captions and avoid magnifying tiny fluctuations.
  const center = (min + max) / 2;
  const span = Math.max(1, max - min);
  const unit = (bottom - top - 44) / span;
  const y = (value) => (top + bottom) / 2 + (center - value) * unit;
  const target = (height < 245 ? 28 : 36) / unit;
  const power = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power >= target) * power;
  const ticks = [];
  const radius = span / 2 + 16 / unit;
  for (let i = Math.ceil((center - radius) / step); i * step <= center + radius; i++) {
    const value = Number((i * step).toFixed(2));
    ticks.push({ value, y: y(value) });
  }
  const left = 10 + Math.max(2, ...ticks.map(({ value }) => String(value).length)) * 7.5;
  const right = width - 19;
  const dx = (right - left) / (times.length - 1);
  const points = times.map((hour, i) => ({
    x: i === times.length - 1 ? right : left + i * dx, y: y(temps[i]), hour,
  }));
  // Keep enough room for a two-digit hour and the active time marker.
  const interval = [1, 2, 3, 4, 6, 12].find((n) => dx * n >= 42) ?? 12;
  const hours = points.filter((_, i) => i % interval === 0);
  const indexAt = (x) => Math.max(0, Math.min(points.length - 1, Math.round((x - left) / dx)));
  return { top, bottom, left, right, ticks, points, hours, path: curve(points), referenceY: y(reference_c), indexAt };
}

function element(name, attrs = {}, text) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function paint(svg, geometry, result, words, gradientId, width, height) {
  const { left, right, top, bottom, points, ticks, hours, path, referenceY } = geometry;
  const label = (x, y, text, attrs) => element("text", { x, y, fill: MUTED, ...attrs }, text);
  const line = (x1, y1, x2, y2, stroke, attrs) =>
    element("line", { x1, y1, x2, y2, stroke, ...attrs });
  const dash = { "stroke-dasharray": "5 5", "stroke-width": 1.5 };
  const gradient = element("linearGradient", { id: gradientId, x1: 0, y1: 0, x2: 0, y2: 1 });
  gradient.append(
    element("stop", { offset: 0, "stop-color": PINE, "stop-opacity": 0.1 }),
    element("stop", { offset: 1, "stop-color": PINE, "stop-opacity": 0.01 }),
  );
  const defs = element("defs");
  defs.append(gradient);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren(defs, element("rect", { width, height, fill: PANEL }));

  // A fixed readout stays visible above the finger, even at the edges.
  const readout = label(21, 20, "", {
    fill: PINE, "font-weight": 650, "font-size": width < 300 ? 13 : 15,
  });
  const reference = `${result.reference_c} °C`;
  const showLabel = width >= 316;
  const keyX = width - (showLabel ? 124 : 65);
  svg.append(
    element("circle", { cx: 8, cy: 15, r: 7, fill: "#e1f0e9" }),
    element("circle", { cx: 8, cy: 15, r: 4, fill: PINE }),
    readout,
    line(keyX, 15, keyX + 16, 15, REFERENCE, dash),
    label(width - 2, 19, showLabel ? `${reference} ${words.reference}` : reference,
      { "text-anchor": "end", fill: REFERENCE, "font-weight": 550 }),
  );

  for (const tick of ticks) {
    const atReference = tick.value === result.reference_c;
    svg.append(label(left - 9, tick.y + 4, tick.value, {
      "text-anchor": "end", fill: atReference ? REFERENCE : MUTED,
    }));
    if (!atReference) svg.append(line(left, tick.y, right, tick.y, "#e2ebe7"));
  }
  svg.append(
    line(left, bottom, right, bottom, "#d5e3dc"),
    element("path", { d: `${path} V${bottom} H${left} Z`, fill: `url(#${gradientId})` }),
    line(left, referenceY, right, referenceY, REFERENCE, dash),
    element("path", { d: path, stroke: PINE, "stroke-width": 2.75, "stroke-linecap": "round", fill: "none" }),
  );

  const hourLabels = hours.map(({ x, hour }) => {
    const text = label(x, bottom + 21, `${hour}h`, { "text-anchor": "middle" });
    svg.append(text);
    return text;
  });
  const cursor = element("g");
  const marker = element("g");
  marker.append(
    element("circle", { r: 10, fill: PINE, opacity: 0.14 }),
    element("circle", { r: 5, fill: PINE, stroke: PANEL, "stroke-width": 2 }),
  );
  const hourLabel = label(0, bottom + 21, "", {
    "text-anchor": "middle", "font-weight": 600, fill: PANEL,
  });
  cursor.append(
    line(0, top, 0, bottom, PINE, { "stroke-dasharray": "3 3", "stroke-opacity": 0.55 }),
    marker,
    element("rect", { x: -17, y: bottom + 6, width: 34, height: 22, rx: 7, fill: PINE }),
    hourLabel,
  );
  svg.append(cursor);

  for (const i of [0, points.length - 1]) {
    const { x, y } = points[i];
    const below = y > points[i ? 0 : points.length - 1].y;
    svg.append(
      element("circle", { cx: x, cy: y, r: 3, fill: PINE }),
      label(x, y + (below ? 20 : -12), `${result.temps[i].toFixed(1)}°`, {
        fill: TEXT, "font-weight": 650, "text-anchor": i ? "end" : "start",
        "paint-order": "stroke", stroke: PANEL, "stroke-width": 4,
      }),
    );
  }

  return (i) => {
    const { x, y, hour } = points[i];
    cursor.setAttribute("transform", `translate(${x} 0)`);
    marker.setAttribute("transform", `translate(0 ${y})`);
    hourLabel.textContent = `${hour}h`;
    hourLabels.forEach((text, j) => {
      text.setAttribute("visibility", Math.abs(hours[j].x - x) < 34 ? "hidden" : "visible");
    });
    readout.textContent = `${hour} ${words.hour}  ·  ${result.temps[i].toFixed(2)} °C`;
    svg.setAttribute("aria-valuenow", hour);
    svg.setAttribute("aria-valuetext", readout.textContent);
  };
}

async function savePng(svg, words, { caption, filename }) {
  // Keep the current cursor and layout. All artwork and fonts are local.
  const { width, height } = svg.viewBox.baseVal;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  context.font = "13px " + svg.getAttribute("font-family");
  const w = Math.max(320, width + 36, Math.ceil(context.measureText(caption).width) + 48);
  const h = height + 116;
  const frame = element("svg", {
    width: w * 2, height: h * 2, viewBox: `0 0 ${w} ${h}`,
    "font-family": svg.getAttribute("font-family"),
  });
  const plot = svg.cloneNode(true);
  plot.setAttribute("x", (w - width) / 2);
  plot.setAttribute("y", 74);
  frame.append(
    element("rect", { width: w, height: h, fill: PANEL }),
    element("text", { x: 20, y: 32, fill: TEXT, "font-size": 18, "font-weight": 600 }, words.title),
    element("text", { x: 20, y: 54, fill: MUTED, "font-size": 13 }, caption),
    plot,
    element("text", { x: 20, y: h - 16, fill: MUTED, "font-size": 12 }, words.note),
  );
  const source = new XMLSerializer().serializeToString(frame);
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    canvas.width = w * 2;
    canvas.height = h * 2;
    context.drawImage(image, 0, 0);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("PNG encoding failed");
    const link = document.createElement("a");
    link.download = filename + ".png";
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
    role: "slider", tabindex: 0, "aria-label": words.label, "aria-orientation": "horizontal",
    "aria-valuemin": result.times[0], "aria-valuemax": result.times[last],
    "font-family": "system-ui, 'PingFang TC', 'Microsoft JhengHei', sans-serif",
    "font-size": 12, display: "block",
  });
  Object.assign(svg.style, {
    touchAction: "pan-y pinch-zoom", userSelect: "none", cursor: "crosshair", fontVariantNumeric: "tabular-nums",
  });
  container.replaceChildren(svg);
  let current = Math.round(last / 2);
  let geometry, update;

  function resize() {
    const width = container.clientWidth, height = container.clientHeight;
    if (!width || !height || (geometry && width === svg.viewBox.baseVal.width && height === svg.viewBox.baseVal.height)) return;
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
    if (!bounds.width) return;
    select(geometry.indexAt((event.clientX - bounds.left) * svg.viewBox.baseVal.width / bounds.width));
  }
  // Capture keeps the first and last samples reachable beyond the plot.
  // A touch tap selects on release. Vertical drags are left to page scrolling.
  let drag;
  svg.addEventListener("pointerdown", (event) => {
    if (drag || !event.isPrimary || event.button !== 0) return;
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      axis: event.pointerType === "mouse" ? "x" : null,
    };
    svg.setPointerCapture(event.pointerId);
    if (drag.axis) point(event);
  });
  svg.addEventListener("pointermove", (event) => {
    if (!drag) {
      if (event.pointerType === "mouse" && !event.buttons) point(event);
      return;
    }
    if (event.pointerId !== drag.id) return;
    if (!drag.axis) {
      const dx = Math.abs(event.clientX - drag.x), dy = Math.abs(event.clientY - drag.y);
      if (Math.max(dx, dy) < 5) return;
      drag.axis = dx > dy ? "x" : "y";
    }
    if (drag.axis === "x") point(event);
  });
  const finish = (event) => {
    if (drag?.id !== event.pointerId) return;
    if (event.type === "pointerup" && drag.axis !== "y") point(event);
    drag = null;
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) svg.addEventListener(type, finish);
  svg.addEventListener("keydown", (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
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
    download: label => savePng(svg, words, label),
  };
}
