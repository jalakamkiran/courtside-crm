import { el } from "./ui.js";

const SVG = "http://www.w3.org/2000/svg";
const ACCENT = "#15803d";
export const SPORT_COLORS = {
  badminton: "#166534",
  swimming: "#0f766e",
  running: "#b45309",
  strength: "#1d4ed8",
};

function svg(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function niceMax(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(value));
  const scaled = value / pow;
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return nice * pow;
}

function showTip(text, event) {
  const tip = document.getElementById("chart-tip");
  if (!tip) return;
  tip.hidden = false;
  tip.textContent = text;
  const x = Math.max(8, Math.min(event.clientX + 12, window.innerWidth - tip.offsetWidth - 12));
  const y = Math.max(8, Math.min(event.clientY + 14, window.innerHeight - tip.offsetHeight - 12));
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

function hideTip() {
  const tip = document.getElementById("chart-tip");
  if (tip) tip.hidden = true;
}

function bindMark(node, text) {
  node.setAttribute("tabindex", "0");
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", text);
  const title = svg("title", {});
  title.textContent = text;
  node.append(title);
  node.addEventListener("mouseenter", (event) => showTip(text, event));
  node.addEventListener("mousemove", (event) => showTip(text, event));
  node.addEventListener("mouseleave", hideTip);
  node.addEventListener("focus", (event) => {
    const rect = node.getBoundingClientRect();
    showTip(text, { clientX: rect.left + rect.width / 2, clientY: rect.top });
  });
  node.addEventListener("blur", hideTip);
}

function heading(title, subtitle) {
  const block = el("div", { class: "chart-head" });
  block.append(el("h2", {}, title));
  if (subtitle) block.append(el("p", { class: "hint" }, subtitle));
  return block;
}

function emptyChart(container, model) {
  container.replaceChildren(heading(model.title, model.subtitle));
  container.append(el("p", { class: "empty" }, model.emptyText || "No sessions in this range yet."));
  container.setAttribute("aria-busy", "false");
}

function axisText(x, y, text, anchor = "middle") {
  const node = svg("text", { x, y, "text-anchor": anchor, fill: "#3f3f46", "font-size": "12" });
  node.textContent = text;
  return node;
}

export function barChart(container, model) {
  const points = model.points || [];
  if (model.empty || !points.length || points.every((point) => !Number(point.value))) {
    emptyChart(container, model);
    return;
  }
  const width = 640;
  const height = 280;
  const pad = { l: 56, r: 12, t: 16, b: 42 };
  const max = model.max || niceMax(Math.max(...points.map((point) => Number(point.value) || 0)));
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart-svg", role: "img", "aria-label": `${model.title}. ${model.yLabel || ""}`.trim() });
  for (const tick of [0, 0.5, 1]) {
    const y = pad.t + plotH - tick * plotH;
    root.append(svg("line", { x1: pad.l, x2: width - pad.r, y1: y, y2: y, stroke: "#e4e4e7" }));
    root.append(axisText(pad.l - 8, y + 4, model.format ? model.format(max * tick) : String(Math.round(max * tick)), "end"));
  }
  const slot = plotW / points.length;
  points.forEach((point, index) => {
    const value = Number(point.value) || 0;
    const barH = max ? (value / max) * plotH : 0;
    const x = pad.l + index * slot + slot * 0.18;
    const y = pad.t + plotH - barH;
    const rect = svg("rect", {
      x,
      y,
      width: Math.max(slot * 0.64, 1),
      height: Math.max(barH, value ? 1 : 0),
      rx: "3",
      fill: ACCENT,
    });
    bindMark(rect, `${point.label}: ${model.format ? model.format(value) : value}`);
    root.append(rect);
    if (points.length <= 7 || index % 2 === 0 || index === points.length - 1) {
      root.append(axisText(pad.l + index * slot + slot / 2, height - 16, point.label));
    }
  });
  container.replaceChildren(heading(model.title, model.subtitle), root);
  container.setAttribute("aria-busy", "false");
}

export function areaChart(container, model) {
  const points = model.points || [];
  if (model.empty || !points.length || points.every((point) => !Number(point.total ?? point.value))) {
    emptyChart(container, model);
    return;
  }
  const width = 640;
  const height = 280;
  const pad = { l: 56, r: 16, t: 16, b: 42 };
  const max = model.max || niceMax(Math.max(...points.map((point) => Number(point.value) || 0)));
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart-svg", role: "img", "aria-label": `${model.title}. ${model.yLabel || ""}`.trim() });
  for (const tick of [0, 0.5, 1]) {
    const y = pad.t + plotH - tick * plotH;
    root.append(svg("line", { x1: pad.l, x2: width - pad.r, y1: y, y2: y, stroke: "#e4e4e7" }));
    root.append(axisText(pad.l - 8, y + 4, model.format ? model.format(max * tick) : String(Math.round(max * tick)), "end"));
  }
  const coords = points.map((point, index) => {
    const x = pad.l + (points.length === 1 ? plotW / 2 : (index / (points.length - 1)) * plotW);
    const y = pad.t + plotH - ((Number(point.value) || 0) / max) * plotH;
    return { x, y, point };
  });
  const line = coords.map((coord) => `${coord.x},${coord.y}`).join(" ");
  const area = `${pad.l},${pad.t + plotH} ${line} ${coords.at(-1).x},${pad.t + plotH}`;
  root.append(svg("polygon", { points: area, fill: ACCENT, "fill-opacity": "0.14" }));
  root.append(svg("polyline", { points: line, fill: "none", stroke: ACCENT, "stroke-width": "2.5", "stroke-linejoin": "round" }));
  coords.forEach((coord, index) => {
    const dot = svg("circle", { cx: coord.x, cy: coord.y, r: "5", fill: ACCENT });
    const value = model.format ? model.format(coord.point.value) : coord.point.value;
    bindMark(dot, `${coord.point.label}: ${value}`);
    root.append(dot);
    if (points.length <= 7 || index % 2 === 0 || index === points.length - 1) {
      root.append(axisText(coord.x, height - 16, coord.point.label));
    }
  });
  container.replaceChildren(heading(model.title, model.subtitle), root);
  container.setAttribute("aria-busy", "false");
}

export function horizontalBarChart(container, model) {
  const points = model.points || [];
  if (model.empty || !points.length || points.every((point) => !Number(point.value))) {
    emptyChart(container, model);
    return;
  }
  const width = 640;
  const rowH = 40;
  const height = points.length * rowH + 28;
  const labelW = 110;
  const padR = 48;
  const max = niceMax(Math.max(...points.map((point) => Number(point.value) || 0)));
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart-svg", role: "img", "aria-label": model.title });
  points.forEach((point, index) => {
    const value = Number(point.value) || 0;
    const y = 16 + index * rowH;
    const barW = max ? (value / max) * (width - labelW - padR) : 0;
    root.append(axisText(8, y + 18, point.label || point.stage, "start"));
    const rect = svg("rect", { x: labelW, y: y + 6, width: Math.max(barW, value ? 2 : 0), height: 16, rx: "4", fill: ACCENT });
    bindMark(rect, `${point.label || point.stage}: ${value}`);
    root.append(rect);
    root.append(axisText(labelW + barW + 8, y + 18, String(value), "start"));
  });
  container.replaceChildren(heading(model.title, model.subtitle), root);
  container.setAttribute("aria-busy", "false");
}

export function stackedBarChart(container, model) {
  const weeks = model.weeks || [];
  const series = model.series || [];
  const totals = weeks.map((_, index) => series.reduce((sum, item) => sum + (Number(item.values[index]) || 0), 0));
  if (model.empty || !weeks.length || totals.every((total) => total === 0)) {
    emptyChart(container, model);
    return;
  }
  const width = 640;
  const height = 280;
  const pad = { l: 56, r: 12, t: 16, b: 42 };
  const max = niceMax(Math.max(...totals));
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart-svg", role: "img", "aria-label": `${model.title}. ${model.yLabel || "Load"}`.trim() });
  for (const tick of [0, 0.5, 1]) {
    const y = pad.t + plotH - tick * plotH;
    root.append(svg("line", { x1: pad.l, x2: width - pad.r, y1: y, y2: y, stroke: "#e4e4e7" }));
    root.append(axisText(pad.l - 8, y + 4, String(Math.round(max * tick)), "end"));
  }
  const slot = plotW / weeks.length;
  weeks.forEach((week, index) => {
    let cursor = pad.t + plotH;
    for (const item of series) {
      const value = Number(item.values[index]) || 0;
      const barH = max ? (value / max) * plotH : 0;
      cursor -= barH;
      if (!barH) continue;
      const rect = svg("rect", {
        x: pad.l + index * slot + slot * 0.18,
        y: cursor,
        width: Math.max(slot * 0.64, 1),
        height: barH,
        fill: SPORT_COLORS[item.sport] || ACCENT,
      });
      bindMark(rect, `${week.label} · ${item.label}: ${value}`);
      root.append(rect);
    }
    if (weeks.length <= 7 || index % 2 === 0 || index === weeks.length - 1) {
      root.append(axisText(pad.l + index * slot + slot / 2, height - 16, week.label));
    }
  });
  const legend = el("ul", { class: "legend" });
  for (const item of series) {
    const swatch = el("span", { class: "swatch" });
    swatch.style.background = SPORT_COLORS[item.sport] || ACCENT;
    legend.append(el("li", {}, [swatch, item.label]));
  }
  container.replaceChildren(heading(model.title, model.subtitle), root, legend);
  container.setAttribute("aria-busy", "false");
}
