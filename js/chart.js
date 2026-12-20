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

function formatTick(tick) {
  return Number(tick).toFixed(Math.abs(tick) >= 10 ? 0 : 1);
}

function panel({ x, yOf, left, right, top, bottom, ticks, color, points, title, rangeUnit, maxRange }) {
  const yTicks = ticks.map((tick) => {
    const yy = yOf(tick);
    return `<line x1="${left}" y1="${yy}" x2="${right}" y2="${yy}" stroke="#eceae4"></line>
      <text x="${left - 8}" y="${yy + 4}" text-anchor="end" font-size="11" fill="#444">${formatTick(tick)}</text>`;
  }).join("");
  const xTicks = [0, 0.5, 1].map((f) => {
    const tick = f * maxRange;
    return `<text x="${x(tick)}" y="${bottom + 16}" text-anchor="middle" font-size="11" fill="#444">${Math.round(tick)}</text>`;
  }).join("");
  return `
    <text x="${left}" y="${top - 6}" font-size="12" fill="${color}">${title}</text>
    <line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="#8a8a8a"></line>
    <line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="#8a8a8a"></line>
    ${yTicks}
    ${xTicks}
    <polyline fill="none" stroke="${color}" stroke-width="2.2" points="${polyline(points)}"></polyline>
    <text x="${(left + right) / 2}" y="${bottom + 30}" text-anchor="middle" font-size="11" fill="#444">Range (${rangeUnit})</text>
  `;
}

export function trajectoryChartSvg(rows, options = {}) {
  const width = 640;
  const dropUnit = options.dropUnit || "in";
  const rangeUnit = options.rangeUnit || "yd";
  const maxRange = Math.max(...rows.map((row) => row.range), 1);
  const maxDrop = Math.max(...rows.map((row) => Math.abs(row.drop)), 1);
  const winds = rows.map((row) => -(row.wind || 0));
  const maxWindAbs = Math.max(...winds.map((w) => Math.abs(w)), 0);
  const hasWind = maxWindAbs > 1e-6;
  const height = hasWind ? 420 : 250;
  const pad = { l: 52, r: 18 };
  const innerW = width - pad.l - pad.r;
  const panelH = hasWind ? 150 : 180;
  const dropMax = niceMax(maxDrop);
  const windMax = niceMax(maxWindAbs);
  const left = pad.l;
  const right = pad.l + innerW;

  const x = (range) => pad.l + (range / maxRange) * innerW;
  const dropTop = 22;
  const dropBottom = dropTop + panelH;
  const yDrop = (drop) => dropTop + (Math.max(drop, 0) / dropMax) * panelH;
  const dropPts = rows.map((row) => ({ x: x(row.range), y: yDrop(Math.max(row.drop, 0)) }));

  let windMarkup = "";
  if (hasWind) {
    const windTop = dropBottom + 56;
    const windBottom = windTop + panelH;
    const yWind = (wind) => windTop + ((windMax - wind) / (2 * windMax)) * panelH;
    const windPts = rows.map((row) => ({ x: x(row.range), y: yWind(-(row.wind || 0)) }));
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
      title: `Windage (${dropUnit}, + right)`,
      rangeUnit,
      maxRange,
    });
  }

  return `<svg class="traj-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Trajectory drop and windage chart">
    <rect x="0" y="0" width="${width}" height="${height}" fill="#fff"></rect>
    ${panel({
      x,
      yOf: yDrop,
      left,
      right,
      top: dropTop,
      bottom: dropBottom,
      ticks: [0, dropMax / 2, dropMax],
      color: "#1f4e79",
      points: dropPts,
      title: `Drop below LOS (${dropUnit})`,
      rangeUnit,
      maxRange,
    })}
    ${windMarkup}
  </svg>`;
}
