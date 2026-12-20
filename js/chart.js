import { escapeHtml } from "./escape.js";

function niceMax(value) {
  if (!(value > 0)) return 1;
  const exp = 10 ** Math.floor(Math.log10(value));
  const n = value / exp;
  const nice = n <= 1 ? 1 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 5 ? 5 : n <= 7.5 ? 7.5 : 10;
  return nice * exp;
}

function polyline(points) {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
}

const CHART_ZERO_TOL = 0.05;

function chartDrop(drop) {
  return Math.abs(drop) < CHART_ZERO_TOL ? 0 : drop;
}

function formatTick(tick) {
  const value = Math.abs(tick) < CHART_ZERO_TOL ? 0 : tick;
  return Number(value).toFixed(Math.abs(value) >= 10 ? 0 : 1);
}

function panel({ x, yOf, left, right, top, bottom, ticks, color, points, title, rangeUnit, maxRange, zeroY, overlay }) {
  const yTicks = ticks.map((tick) => {
    const yy = yOf(tick);
    return `<line x1="${left}" y1="${yy}" x2="${right}" y2="${yy}" stroke="#eceae4"></line>
      <text x="${left - 8}" y="${yy + 4}" text-anchor="end" font-size="11" fill="#444">${formatTick(tick)}</text>`;
  }).join("");
  const xTicks = [0, 0.5, 1].map((f) => {
    const tick = f * maxRange;
    return `<text x="${x(tick)}" y="${bottom + 16}" text-anchor="middle" font-size="11" fill="#444">${Math.round(tick)}</text>`;
  }).join("");
  const zeroLabel = title.startsWith("Drop") ? "0 / LOS" : "0";
  const zeroLine = zeroY == null
    ? ""
    : `<line class="los-line" x1="${left}" y1="${zeroY}" x2="${right}" y2="${zeroY}" stroke="#1b1b1b" stroke-width="1.4" stroke-dasharray="4 3"></line>
       <text x="${right - 4}" y="${zeroY - 4}" text-anchor="end" font-size="10" fill="#1b1b1b">${zeroLabel}</text>`;
  return `
    <text x="${left}" y="${top - 6}" font-size="12" fill="${color}">${escapeHtml(title)}</text>
    <line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="#8a8a8a"></line>
    <line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="#8a8a8a"></line>
    ${yTicks}
    ${zeroLine}
    ${xTicks}
    <polyline fill="none" stroke="${color}" stroke-width="2.2" points="${polyline(points)}"></polyline>
    ${overlay ? `<polyline fill="none" stroke="${overlay.color}" stroke-width="2.2" stroke-dasharray="${overlay.dash || "6 4"}" points="${polyline(overlay.points)}"></polyline>` : ""}
    <text x="${(left + right) / 2}" y="${bottom + 30}" text-anchor="middle" font-size="11" fill="#444">Range (${escapeHtml(rangeUnit)})</text>
  `;
}

export function trajectoryChartSvg(rows, options = {}) {
  const width = 640;
  const dropUnit = options.dropUnit || "in";
  const rangeUnit = options.rangeUnit || "yd";
  const compareRows = Array.isArray(options.compareRows) ? options.compareRows : [];
  const maxRange = Math.max(...rows.map((row) => row.range), ...compareRows.map((row) => row.range), 1);
  const drops = [...rows, ...compareRows].map((row) => chartDrop(row.drop));
  const drifts = [...rows, ...compareRows].map((row) => row.wind || 0);
  const dropMinRaw = Math.min(0, ...drops);
  const dropMaxRaw = Math.max(0, ...drops);
  // Scale the above-LOS rise and below-LOS drop independently so a small
  // mid-range rise is not flattened against a large terminal drop.
  // Keep a floor on the rise band so a -0.1 in bump is not stretched to the top.
  const riseFloor = dropUnit === "cm" ? 5 : 2;
  const dropMin = dropMinRaw < 0 ? -Math.max(niceMax(Math.abs(dropMinRaw)), riseFloor) : 0;
  const dropMax = dropMaxRaw > 0 ? niceMax(dropMaxRaw) : 1;
  const maxWindAbs = Math.max(...drifts.map((w) => Math.abs(w)), 0);
  const hasWind = maxWindAbs > 1e-6;
  const height = hasWind ? 430 : 260;
  const pad = { l: 52, r: 18 };
  const innerW = width - pad.l - pad.r;
  const panelH = hasWind ? 150 : 180;
  const windMax = niceMax(maxWindAbs);
  const left = pad.l;
  const right = pad.l + innerW;

  const x = (range) => pad.l + (range / maxRange) * innerW;
  const dropTop = 28;
  const dropBottom = dropTop + panelH;
  // Give the above-LOS rise its own band so a few inches of rise stay readable
  // next to a large terminal drop. LOS stays a distinct reference line.
  const riseFrac = dropMin < 0 ? 0.32 : 0;
  const yDrop = (drop) => {
    if (drop <= 0) {
      const span = 0 - dropMin || 1;
      return dropTop + ((drop - dropMin) / span) * riseFrac * panelH;
    }
    return dropTop + riseFrac * panelH + (drop / (dropMax || 1)) * (1 - riseFrac) * panelH;
  };
  const dropPts = rows.map((row) => ({ x: x(row.range), y: yDrop(chartDrop(row.drop)) }));
  const compareDropPts = compareRows.map((row) => ({ x: x(row.range), y: yDrop(chartDrop(row.drop)) }));
  const dropTicks = dropMin < 0 ? [dropMin, 0, dropMax / 2, dropMax] : [0, dropMax / 2, dropMax];
  const legend = compareRows.length
    ? `<g class="chart-legend">
        <line x1="${left}" y1="${height - 10}" x2="${left + 22}" y2="${height - 10}" stroke="#1f4e79" stroke-width="2.2"></line>
        <text x="${left + 26}" y="${height - 6}" font-size="11" fill="#1f4e79">${escapeHtml(options.primaryLabel || "Load A")}</text>
        <line x1="${left + 120}" y1="${height - 10}" x2="${left + 142}" y2="${height - 10}" stroke="#0f766e" stroke-width="2.2" stroke-dasharray="6 4"></line>
        <text x="${left + 146}" y="${height - 6}" font-size="11" fill="#0f766e">${escapeHtml(options.compareLabel || "Load B")}</text>
      </g>`
    : "";
  const chartHeight = compareRows.length ? height + 18 : height;

  let windMarkup = "";
  if (hasWind) {
    const windTop = dropBottom + 56;
    const windBottom = windTop + panelH;
    // Physical drift: engine +z / +lateralM is right.
    const yWind = (wind) => windTop + ((windMax - wind) / (2 * windMax)) * panelH;
    const windPts = rows.map((row) => ({ x: x(row.range), y: yWind(row.wind || 0) }));
    const compareWindPts = compareRows.map((row) => ({ x: x(row.range), y: yWind(row.wind || 0) }));
    windMarkup = panel({
      x,
      yOf: yWind,
      left,
      right,
      top: windTop,
      bottom: windBottom,
      ticks: [windMax, 0, -windMax],
      color: "#b45309",
      points: windPts,
      title: `Bullet drift (${dropUnit}, + Right / − Left)`,
      rangeUnit,
      maxRange,
      zeroY: yWind(0),
      overlay: compareRows.length ? { color: "#9a3412", dash: "6 4", points: compareWindPts } : null,
    });
  }

  return `<svg class="traj-chart" viewBox="0 0 ${width} ${chartHeight}" role="img" aria-label="Trajectory drop and windage chart">
    <rect x="0" y="0" width="${width}" height="${chartHeight}" fill="#fff"></rect>
    ${panel({
      x,
      yOf: yDrop,
      left,
      right,
      top: dropTop,
      bottom: dropBottom,
      ticks: dropTicks,
      color: "#1f4e79",
      points: dropPts,
      title: `Drop below LOS (${dropUnit}, − above / + below)`,
      rangeUnit,
      maxRange,
      zeroY: yDrop(0),
      overlay: compareRows.length ? { color: "#0f766e", dash: "6 4", points: compareDropPts } : null,
    })}
    ${windMarkup}
    ${legend}
  </svg>`;
}
