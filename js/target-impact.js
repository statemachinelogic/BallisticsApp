import { escapeHtml } from "./escape.js";

const IN_PER_CM = 1 / 2.54;
const MOA_INCHES_AT_100_YD = 1.0472;
const ZERO_DROP_TOL_IN = 0.08;
const APEX_RISE_IN = 0.4;
const APEX_RISE_CM = 1.0;
const ON_TARGET_PAD_IN = 0.12;
const LABEL_GAP = 3;

export const IDPA_SCORING = {
  widthIn: 17.375,
  heightIn: 30,
  headIn: 6,
  headZeroIn: 4,
  chestZeroIn: 8,
  minusOneWidthIn: 12,
};

const IDPA_CX = IDPA_SCORING.widthIn / 2;
const IDPA_HEAD_X = IDPA_CX - IDPA_SCORING.headIn / 2;
const IDPA_POA_Y = 13.5;

export const TARGET_PRESETS = {
  idpa: {
    id: "idpa",
    label: 'IDPA (17.38" × 30")',
    widthIn: IDPA_SCORING.widthIn,
    heightIn: IDPA_SCORING.heightIn,
    poa: { x: IDPA_CX, y: IDPA_POA_Y },
  },
  uspsa: {
    id: "uspsa",
    label: 'USPSA (17.72" × 29.53")',
    widthIn: 45 * IN_PER_CM,
    heightIn: 75 * IN_PER_CM,
    poa: { x: 22.5 * IN_PER_CM, y: 34 * IN_PER_CM },
  },
};

export function targetPresetLabel(id, distanceUnit = "yd") {
  const metric = distanceUnit === "m";
  if (id === "uspsa") {
    return metric ? "USPSA (45 × 75 cm)" : 'USPSA (17.72" × 29.53")';
  }
  return metric ? "IDPA (44.1 × 76.2 cm)" : 'IDPA (17.38" × 30")';
}

// Official IDPA scoring silhouette: 17.375" × 30", 2" × 3" shoulder bevels,
// 16" straight sides, and 5" lower bevels.
const IDPA_BODY = [
  [2.0, 6],
  [0, 9],
  [0, 25],
  [3.2, 30],
  [14.175, 30],
  [17.375, 25],
  [17.375, 9],
  [15.375, 6],
];

// -1 torso: 12" wide, 10" straight sides, 5" lower bevel, 6" bottom.
const IDPA_MINUS_ONE = [
  [4.6875, 8.1],
  [2.6875, 10.1],
  [2.6875, 20.1],
  [5.6875, 25.1],
  [11.6875, 25.1],
  [14.6875, 20.1],
  [14.6875, 10.1],
  [12.6875, 8.1],
];

const USPSA_BODY_CM = [
  [5, 15],
  [0, 20],
  [0, 60],
  [7.5, 75],
  [37.5, 75],
  [45, 60],
  [45, 20],
  [40, 15],
];

const USPSA_C_CM = [
  [7.5, 15],
  [7.5, 60],
  [12, 70.5],
  [33, 70.5],
  [37.5, 60],
  [37.5, 15],
];

function cmPoly(points) {
  return points.map(([x, y]) => [x * IN_PER_CM, y * IN_PER_CM]);
}

export function targetById(id) {
  return TARGET_PRESETS[id] || TARGET_PRESETS.idpa;
}

export function pointInPolygon(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function inRect(x, y, rect, pad = 0) {
  return x >= rect.x - pad && x <= rect.x + rect.w + pad && y >= rect.y - pad && y <= rect.y + rect.h + pad;
}

export function impactOnTarget(targetId, xIn, yIn) {
  const pad = ON_TARGET_PAD_IN;
  if (targetId === "uspsa") {
    const x = xIn / IN_PER_CM;
    const y = yIn / IN_PER_CM;
    if (inRect(x, y, { x: 15, y: 0, w: 15, h: 15 }, pad / IN_PER_CM)) return true;
    return pointInPolygon(x, y, USPSA_BODY_CM) || (
      x >= -pad / IN_PER_CM && x <= 45 + pad / IN_PER_CM && y >= 15 && y <= 75 + pad / IN_PER_CM
      && pointInPolygon(
        Math.min(45, Math.max(0, x)),
        Math.min(75, Math.max(15, y)),
        USPSA_BODY_CM,
      )
    );
  }
  if (inRect(xIn, yIn, { x: IDPA_HEAD_X, y: 0, w: 6, h: 6 }, pad)) return true;
  return pointInPolygon(xIn, yIn, IDPA_BODY);
}

export function dropToInches(drop, dropUnit) {
  return dropUnit === "cm" ? drop / 2.54 : drop;
}

export function rangeToYards(range, distanceUnit) {
  if (distanceUnit === "m") return range / 0.9144;
  if (distanceUnit === "ft") return range / 3;
  return range;
}

export function moaDiameterInches(moa, range, distanceUnit) {
  if (!(moa > 0) || !(range > 0)) return 0;
  return moa * (rangeToYards(range, distanceUnit) / 100) * MOA_INCHES_AT_100_YD;
}

export function interpolateRow(rows, range) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const sorted = rows;
  if (range <= sorted[0].range) {
    return { range, drop: sorted[0].drop, wind: sorted[0].wind || 0 };
  }
  if (range >= sorted[sorted.length - 1].range) {
    const last = sorted[sorted.length - 1];
    return { range, drop: last.drop, wind: last.wind || 0 };
  }
  for (let i = 1; i < sorted.length; i += 1) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (range > b.range) continue;
    const span = b.range - a.range || 1;
    const t = (range - a.range) / span;
    return {
      range,
      drop: a.drop + (b.drop - a.drop) * t,
      wind: (a.wind || 0) + ((b.wind || 0) - (a.wind || 0)) * t,
    };
  }
  const last = sorted[sorted.length - 1];
  return { range, drop: last.drop, wind: last.wind || 0 };
}

function withZeroSample(rows, options) {
  const list = (rows || [])
    .map((row) => ({
      range: Number(row.range),
      drop: Number(row.drop),
      wind: Number(row.wind || 0),
    }))
    .filter((row) => Number.isFinite(row.range) && Number.isFinite(row.drop))
    .sort((a, b) => a.range - b.range);
  const sight = Number(options.sightHeight);
  if (Number.isFinite(sight) && (list.length === 0 || list[0].range > 1e-6)) {
    list.unshift({ range: 0, drop: sight, wind: 0 });
  }
  return list;
}

export function findFarZeroRange(rows, zeroRange, dropUnit = "in") {
  const samples = rows || [];
  const zero = Number(zeroRange);
  if (!Number.isFinite(zero) || samples.length < 2) return null;
  const tol = dropUnit === "cm" ? ZERO_DROP_TOL_IN * 2.54 : ZERO_DROP_TOL_IN;
  let seenRise = false;
  for (let i = 1; i < samples.length; i += 1) {
    const a = samples[i - 1];
    const b = samples[i];
    if (b.range <= zero + 1e-6) continue;
    if (a.drop < -tol || b.drop < -tol) seenRise = true;
    if (!seenRise) continue;
    if (a.drop < -tol && b.drop >= -tol) {
      const denom = b.drop - a.drop;
      const t = Math.abs(denom) < 1e-12 ? 1 : (0 - a.drop) / denom;
      const range = a.range + Math.min(1, Math.max(0, t)) * (b.range - a.range);
      if (range > zero + 5) return range;
    }
  }
  return null;
}

export function findApex(rows, dropUnit = "in") {
  const samples = rows || [];
  if (!samples.length) return null;
  let best = samples[0];
  for (const row of samples) {
    if (row.drop < best.drop) best = row;
  }
  const threshold = dropUnit === "cm" ? -APEX_RISE_CM : -APEX_RISE_IN;
  if (best.drop > threshold) return null;
  return best;
}

function milestoneRanges(distanceUnit, maxRange) {
  const max = Number(maxRange) || 0;
  const base = distanceUnit === "ft"
    ? [0, 50, 75, 100, 150, 200, 300, 450, 600, 750, 900, 1050, 1200, 1500]
    : [0, 25, 50, 75, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 700, 800, 900, 1000];
  return base.filter((range) => range <= max + 1e-6);
}

function isPreferredMilestone(range, distanceUnit) {
  if (range === 25) return true;
  if (distanceUnit === "ft") return range % 100 === 0 || range === 50 || range === 150 || range === 200;
  return range === 50 || range % 100 === 0 || range === 150 || range === 250;
}

function nearlyEqual(a, b, tol) {
  return Math.abs(a - b) <= tol;
}

function uniqueSorted(values, tol) {
  const out = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    if (!out.some((seen) => nearlyEqual(seen, value, tol))) out.push(value);
  }
  return out;
}

function impactXY(sample, options) {
  const dropIn = dropToInches(sample.drop, options.dropUnit);
  const windIn = options.includeWind ? dropToInches(sample.wind || 0, options.dropUnit) : 0;
  const target = targetById(options.targetId);
  return {
    xIn: target.poa.x + windIn,
    yIn: target.poa.y + dropIn,
    dropIn,
    windIn,
  };
}

function sampleOnTarget(sample, options) {
  const { xIn, yIn } = impactXY(sample, options);
  return impactOnTarget(options.targetId || "idpa", xIn, yIn);
}

function pickSpread(items, count) {
  if (count <= 0 || items.length === 0) return [];
  if (items.length <= count) return items.slice();
  if (count === 1) return [items[Math.floor((items.length - 1) / 2)]];
  const picked = [];
  for (let i = 0; i < count; i += 1) {
    const idx = Math.round((i * (items.length - 1)) / (count - 1));
    const item = items[idx];
    if (!picked.includes(item)) picked.push(item);
  }
  let cursor = 0;
  while (picked.length < count && cursor < items.length) {
    if (!picked.includes(items[cursor])) picked.push(items[cursor]);
    cursor += 1;
  }
  return picked.sort((a, b) => a - b);
}

export function formatRangeNumber(range) {
  if (!Number.isFinite(range)) return "";
  if (Math.abs(range - Math.round(range)) < 0.05) return String(Math.round(range));
  return range.toFixed(1);
}

export function impactLabel(mark, distanceUnit) {
  const unit = distanceUnit || "yd";
  if (mark.kind === "zero") {
    if (mark.farZeroRange != null) {
      return `${formatRangeNumber(mark.range)}/${formatRangeNumber(mark.farZeroRange)} ${unit} Zero`;
    }
    return `${formatRangeNumber(mark.range)} ${unit} Zero`;
  }
  if (mark.kind === "apex") return `${formatRangeNumber(mark.range)} ${unit} apex`;
  return `${formatRangeNumber(mark.range)} ${unit}`;
}

export function selectImpactMarks(rows, options = {}) {
  const distanceUnit = options.distanceUnit || "yd";
  const dropUnit = options.dropUnit || "in";
  const zeroRange = Number(options.zeroRange);
  const maxRange = Number(options.maxRange) || Math.max(0, ...(rows || []).map((row) => Number(row.range) || 0));
  const samples = withZeroSample(rows, options);
  const rangeTol = distanceUnit === "m" ? 2 : distanceUnit === "ft" ? 6 : 2;
  const farZeroRange = Number.isFinite(zeroRange) ? findFarZeroRange(samples, zeroRange, dropUnit) : null;
  const apex = findApex(samples, dropUnit);
  const candidates = uniqueSorted([
    ...milestoneRanges(distanceUnit, maxRange),
    ...(Number.isFinite(zeroRange) ? [zeroRange] : []),
    ...(apex ? [apex.range] : []),
    maxRange,
  ].filter((range) => range > 0 && range <= maxRange + 1e-6), rangeTol * 0.25);

  const evaluated = candidates.map((range) => {
    const sample = interpolateRow(samples, range);
    const onTarget = sample ? sampleOnTarget(sample, { ...options, dropUnit }) : false;
    return { range, sample, onTarget };
  });

  const zeroSample = Number.isFinite(zeroRange)
    ? interpolateRow(samples, zeroRange) || { range: zeroRange, drop: 0, wind: 0 }
    : { range: 0, drop: 0, wind: 0 };
  zeroSample.drop = Math.abs(dropToInches(zeroSample.drop, dropUnit)) < ZERO_DROP_TOL_IN ? 0 : zeroSample.drop;

  const marks = [{
    range: Number.isFinite(zeroRange) ? zeroRange : 0,
    drop: 0,
    wind: options.includeWind ? (zeroSample.wind || 0) : 0,
    kind: "zero",
    farZeroRange: farZeroRange != null ? farZeroRange : null,
  }];

  const reserved = [marks[0].range];
  if (apex && apex.range > 0 && !nearlyEqual(apex.range, marks[0].range, rangeTol)) {
    const apexSample = interpolateRow(samples, apex.range);
    if (apexSample && sampleOnTarget(apexSample, { ...options, dropUnit })) {
      marks.push({
        range: apex.range,
        drop: apexSample.drop,
        wind: apexSample.wind || 0,
        kind: "apex",
        farZeroRange: null,
      });
      reserved.push(apex.range);
    }
  }

  const pool = evaluated
    .filter((item) => item.onTarget && item.sample && item.range > 0)
    .filter((item) => !reserved.some((range) => nearlyEqual(range, item.range, rangeTol)))
    .filter((item) => farZeroRange == null || !nearlyEqual(item.range, farZeroRange, rangeTol))
    .map((item) => item.range);

  const maxMarks = 8;
  const minMarks = 6;
  const room = Math.max(0, maxMarks - marks.length);
  const preferred = pool.filter((range) => isPreferredMilestone(range, distanceUnit));
  const secondary = pool.filter((range) => !isPreferredMilestone(range, distanceUnit));
  let chosen = preferred.length > room ? pickSpread(preferred, room) : preferred.slice();
  if (chosen.length < room) {
    const extraRoom = room - chosen.length;
    chosen = chosen.concat(secondary.length > extraRoom ? pickSpread(secondary, extraRoom) : secondary);
  }

  if (marks.length + chosen.length < minMarks) {
    const extras = [];
    const step = distanceUnit === "ft" ? 25 : distanceUnit === "m" ? 10 : 10;
    for (let range = step; range <= maxRange + 1e-6; range += step) {
      if (range <= 0) continue;
      if (reserved.some((seen) => nearlyEqual(seen, range, rangeTol))) continue;
      if (chosen.some((seen) => nearlyEqual(seen, range, rangeTol))) continue;
      if (farZeroRange != null && nearlyEqual(range, farZeroRange, rangeTol)) continue;
      const sample = interpolateRow(samples, range);
      if (sample && sampleOnTarget(sample, { ...options, dropUnit })) extras.push(range);
    }
    for (const range of extras) {
      if (marks.length + chosen.length >= minMarks) break;
      chosen.push(range);
    }
    chosen = uniqueSorted(chosen, rangeTol * 0.25);
    if (marks.length + chosen.length > maxMarks) {
      chosen = pickSpread(chosen, maxMarks - marks.length);
    }
  }

  for (const range of chosen) {
    const sample = interpolateRow(samples, range);
    if (!sample) continue;
    marks.push({
      range,
      drop: sample.drop,
      wind: sample.wind || 0,
      kind: "milestone",
      farZeroRange: null,
    });
  }

  marks.sort((a, b) => a.range - b.range);

  let offTarget = null;
  for (const item of evaluated) {
    if (!item.sample || item.range <= 0) continue;
    const { yIn } = impactXY(item.sample, { ...options, dropUnit });
    const target = targetById(options.targetId);
    if (yIn > target.heightIn + ON_TARGET_PAD_IN) {
      offTarget = { range: item.range, drop: item.sample.drop, wind: item.sample.wind || 0 };
      break;
    }
  }
  if (!offTarget) {
    for (const row of samples) {
      const { yIn } = impactXY(row, { ...options, dropUnit });
      const target = targetById(options.targetId);
      if (row.range > 0 && yIn > target.heightIn + ON_TARGET_PAD_IN) {
        offTarget = { range: row.range, drop: row.drop, wind: row.wind || 0 };
        break;
      }
    }
  }

  return {
    marks: marks.slice(0, maxMarks),
    farZeroRange,
    apexRange: apex ? apex.range : null,
    offTarget,
    samples,
  };
}

function polygonPoints(points, xOf, yOf) {
  return points.map(([x, y]) => `${xOf(x).toFixed(1)},${yOf(y).toFixed(1)}`).join(" ");
}

function estimateLabelWidth(text, fontSize) {
  return Math.max(28, String(text).length * fontSize * 0.56);
}

export function boxesOverlap(a, b, gap = LABEL_GAP) {
  return !(
    a.x + a.w + gap <= b.x
    || b.x + b.w + gap <= a.x
    || a.y + a.h + gap <= b.y
    || b.y + b.h + gap <= a.y
  );
}

export function layoutImpactLabels(marks, layout) {
  const fontSize = layout.fontSize || 12;
  const labelH = fontSize + 4;
  const placed = marks.map((mark, index) => ({
    ...mark,
    index,
    side: "right",
    labelY: mark.y,
  }));
  placed.sort((a, b) => a.y - b.y || a.range - b.range);

  for (let i = 0; i < placed.length; i += 1) {
    const prev = placed[i - 1];
    const close = prev && Math.abs(placed[i].y - prev.y) < labelH + 6;
    if (i === 0) placed[i].side = "right";
    else if (close) placed[i].side = prev.side === "right" ? "left" : "right";
    else placed[i].side = "right";
  }

  const sides = { left: [], right: [] };
  for (const item of placed) sides[item.side].push(item);

  for (const side of ["left", "right"]) {
    const group = sides[side];
    for (let i = 0; i < group.length; i += 1) {
      group[i].labelY = group[i].y;
      if (i === 0) continue;
      const minY = group[i - 1].labelY + labelH + LABEL_GAP;
      if (group[i].labelY < minY) group[i].labelY = minY;
    }
    const maxY = layout.bottom - 4;
    if (group.length && group[group.length - 1].labelY + labelH > maxY) {
      group[group.length - 1].labelY = maxY - labelH;
      for (let i = group.length - 2; i >= 0; i -= 1) {
        const maxAllowed = group[i + 1].labelY - labelH - LABEL_GAP;
        if (group[i].labelY > maxAllowed) group[i].labelY = maxAllowed;
      }
    }
    const minTop = layout.top + 2;
    if (group.length && group[0].labelY < minTop) {
      group[0].labelY = minTop;
      for (let i = 1; i < group.length; i += 1) {
        const minY = group[i - 1].labelY + labelH + LABEL_GAP;
        if (group[i].labelY < minY) group[i].labelY = minY;
      }
    }
  }

  return placed.map((item) => {
    const text = item.label;
    const w = estimateLabelWidth(text, fontSize);
    const h = labelH;
    let x = item.side === "right" ? layout.rightLabelX : layout.leftLabelX - w;
    if (layout.maxWidth) {
      if (x < 4) x = 4;
      if (x + w > layout.maxWidth - 4) x = layout.maxWidth - 4 - w;
    }
    return {
      ...item,
      box: { x, y: item.labelY - h / 2, w, h },
      textX: item.side === "right" ? layout.rightLabelX : layout.leftLabelX,
      anchor: item.side === "right" ? "start" : "end",
    };
  }).sort((a, b) => a.index - b.index);
}

export function labelsOverlap(layoutMarks) {
  for (let i = 0; i < layoutMarks.length; i += 1) {
    for (let j = i + 1; j < layoutMarks.length; j += 1) {
      if (boxesOverlap(layoutMarks[i].box, layoutMarks[j].box)) return true;
    }
  }
  return false;
}

function svgTitle(text) {
  return `<title>${escapeHtml(text)}</title>`;
}

function idpaMarkup(xOf, yOf, s) {
  const head = { x: xOf(IDPA_HEAD_X), y: yOf(0), w: 6 * s, h: 6 * s };
  return `
    <polygon class="tgt-outer" points="${polygonPoints(IDPA_BODY, xOf, yOf)}" fill="#c4a36a" stroke="#3b2a18" stroke-width="1.6"></polygon>
    <rect class="tgt-head" x="${head.x.toFixed(1)}" y="${head.y.toFixed(1)}" width="${head.w.toFixed(1)}" height="${head.h.toFixed(1)}" fill="#c9aa74" stroke="#3b2a18" stroke-width="1.6"></rect>
    <polygon class="tgt-minus1" points="${polygonPoints(IDPA_MINUS_ONE, xOf, yOf)}" fill="#d4b483" stroke="#3b2a18" stroke-width="1.2"></polygon>
    <circle class="tgt-vital" cx="${xOf(IDPA_CX).toFixed(1)}" cy="${yOf(3).toFixed(1)}" r="${(2 * s).toFixed(1)}" fill="#e6d0a8" stroke="#3b2a18" stroke-width="1.2"></circle>
    <circle class="tgt-vital" cx="${xOf(IDPA_CX).toFixed(1)}" cy="${yOf(IDPA_POA_Y).toFixed(1)}" r="${(4 * s).toFixed(1)}" fill="#e6d0a8" stroke="#3b2a18" stroke-width="1.2"></circle>
    <text x="${xOf(IDPA_CX).toFixed(1)}" y="${(yOf(3) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">-0</text>
    <text x="${xOf(IDPA_CX + 1.7).toFixed(1)}" y="${(yOf(1.15) + 4).toFixed(1)}" text-anchor="middle" font-size="10" fill="#3b2a18">-1</text>
    <text x="${xOf(IDPA_CX).toFixed(1)}" y="${(yOf(IDPA_POA_Y) + 4).toFixed(1)}" text-anchor="middle" font-size="12" fill="#3b2a18">-0</text>
    <text x="${xOf(IDPA_CX).toFixed(1)}" y="${(yOf(8.8) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">-1</text>
    <text x="${xOf(IDPA_CX).toFixed(1)}" y="${(yOf(22.8) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">-1</text>
    <text x="${xOf(1.35).toFixed(1)}" y="${(yOf(16.5) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">-3</text>
    <text x="${xOf(16.02).toFixed(1)}" y="${(yOf(16.5) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">-3</text>
    <text x="${xOf(IDPA_CX).toFixed(1)}" y="${(yOf(27.6) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">-3</text>
  `;
}

function uspsaMarkup(xOf, yOf, s) {
  const body = cmPoly(USPSA_BODY_CM);
  const cZone = cmPoly(USPSA_C_CM);
  const head = {
    x: xOf(15 * IN_PER_CM),
    y: yOf(0),
    w: 15 * IN_PER_CM * s,
    h: 15 * IN_PER_CM * s,
  };
  const aBox = {
    x: xOf(17.5 * IN_PER_CM),
    y: yOf(2.5 * IN_PER_CM),
    w: 10 * IN_PER_CM * s,
    h: 5 * IN_PER_CM * s,
  };
  const aZone = {
    x: xOf(15 * IN_PER_CM),
    y: yOf(20 * IN_PER_CM),
    w: 15 * IN_PER_CM * s,
    h: 28 * IN_PER_CM * s,
  };
  return `
    <polygon class="tgt-outer" points="${polygonPoints(body, xOf, yOf)}" fill="#c4a36a" stroke="#3b2a18" stroke-width="1.6"></polygon>
    <rect class="tgt-head" x="${head.x.toFixed(1)}" y="${head.y.toFixed(1)}" width="${head.w.toFixed(1)}" height="${head.h.toFixed(1)}" fill="#c9aa74" stroke="#3b2a18" stroke-width="1.6"></rect>
    <polygon class="tgt-c" points="${polygonPoints(cZone, xOf, yOf)}" fill="#d4b483" stroke="#3b2a18" stroke-width="1.2"></polygon>
    <rect class="tgt-vital" x="${aZone.x.toFixed(1)}" y="${aZone.y.toFixed(1)}" width="${aZone.w.toFixed(1)}" height="${aZone.h.toFixed(1)}" fill="#e6d0a8" stroke="#3b2a18" stroke-width="1.2"></rect>
    <rect class="tgt-vital" x="${aBox.x.toFixed(1)}" y="${aBox.y.toFixed(1)}" width="${aBox.w.toFixed(1)}" height="${aBox.h.toFixed(1)}" fill="#e6d0a8" stroke="#3b2a18" stroke-width="1.2"></rect>
    <text x="${xOf(22.5 * IN_PER_CM).toFixed(1)}" y="${(yOf(5 * IN_PER_CM) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">A</text>
    <text x="${xOf(22.5 * IN_PER_CM).toFixed(1)}" y="${(yOf(34 * IN_PER_CM) + 4).toFixed(1)}" text-anchor="middle" font-size="12" fill="#3b2a18">A</text>
    <text x="${xOf(11.2 * IN_PER_CM).toFixed(1)}" y="${(yOf(36 * IN_PER_CM) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">C</text>
    <text x="${xOf(33.8 * IN_PER_CM).toFixed(1)}" y="${(yOf(36 * IN_PER_CM) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">C</text>
    <text x="${xOf(4.2 * IN_PER_CM).toFixed(1)}" y="${(yOf(40 * IN_PER_CM) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">D</text>
    <text x="${xOf(40.8 * IN_PER_CM).toFixed(1)}" y="${(yOf(40 * IN_PER_CM) + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#3b2a18">D</text>
  `;
}

function formatDropCallout(drop, dropUnit) {
  const n = Number(drop);
  if (!Number.isFinite(n)) return "";
  const abs = Math.abs(n);
  const digits = abs >= 10 ? 1 : 1;
  const value = abs < 0.05 ? "0.0" : n.toFixed(digits);
  return `${value} ${dropUnit}`;
}

export function targetImpactSvg(rows, options = {}) {
  const target = targetById(options.targetId);
  const distanceUnit = options.distanceUnit || "yd";
  const dropUnit = options.dropUnit || "in";
  const includeWind = Boolean(options.includeWind);
  const groupMoa = Number(options.groupMoa) || 0;
  const selected = selectImpactMarks(rows, { ...options, distanceUnit, dropUnit, includeWind, targetId: target.id });
  const height = 612;
  const targetTop = 42;
  const targetHeightPx = 500;
  const scale = targetHeightPx / target.heightIn;
  const targetWidthPx = target.widthIn * scale;
  const labelsForWidth = selected.marks.map((mark) => impactLabel(mark, distanceUnit));
  const longestLabel = Math.max(72, ...labelsForWidth.map((label) => estimateLabelWidth(label, 12)));
  const gutter = Math.ceil(longestLabel + 18);
  const width = Math.ceil(gutter + targetWidthPx + gutter);
  const targetLeft = gutter;
  const xOf = (xin) => targetLeft + xin * scale;
  const yOf = (yin) => targetTop + yin * scale;
  const poaX = xOf(target.poa.x);
  const poaY = yOf(target.poa.y);

  const plotted = selected.marks.map((mark) => {
    const wind = includeWind ? mark.wind || 0 : 0;
    const xIn = target.poa.x + dropToInches(wind, dropUnit);
    const yIn = target.poa.y + dropToInches(mark.drop, dropUnit);
    return {
      ...mark,
      x: xOf(xIn),
      y: yOf(yIn),
      xIn,
      yIn,
      label: impactLabel(mark, distanceUnit),
    };
  });

  const laidOut = layoutImpactLabels(plotted, {
    fontSize: 12,
    top: 28,
    bottom: height - 42,
    leftLabelX: targetLeft - 10,
    rightLabelX: targetLeft + targetWidthPx + 10,
    maxWidth: width,
  });

  const rings = groupMoa > 0
    ? plotted.map((mark) => {
      const diameterIn = moaDiameterInches(groupMoa, mark.range, distanceUnit);
      if (!(diameterIn > 0)) return "";
      const r = (diameterIn / 2) * scale;
      return `<circle class="moa-ring" data-range="${escapeHtml(String(mark.range))}" cx="${mark.x.toFixed(1)}" cy="${mark.y.toFixed(1)}" r="${r.toFixed(2)}" fill="#d32f2f" fill-opacity="0.13" stroke="#d32f2f" stroke-opacity="0.5" stroke-width="1"></circle>`;
    }).join("")
    : "";

  const leaders = laidOut.map((mark) => {
    const lx = mark.side === "right" ? mark.box.x : mark.box.x + mark.box.w;
    return `<line class="impact-leader" x1="${mark.x.toFixed(1)}" y1="${mark.y.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${mark.labelY.toFixed(1)}" stroke="#7a1f1f" stroke-width="0.8"></line>`;
  }).join("");

  const dots = laidOut.map((mark, index) => {
    const dropText = formatDropCallout(mark.drop, dropUnit);
    const windText = includeWind ? `, wind ${formatDropCallout(mark.wind || 0, dropUnit)}` : "";
    const title = `${mark.label}: drop ${dropText}${windText}`;
    return `<g class="impact-mark" tabindex="${index === 0 ? "0" : "-1"}" data-mark-index="${index}" aria-label="${escapeHtml(title)}">
      ${svgTitle(title)}
      <circle cx="${mark.x.toFixed(1)}" cy="${mark.y.toFixed(1)}" r="3.3" fill="#d32f2f" stroke="#fff" stroke-width="0.8"></circle>
      <text x="${mark.textX.toFixed(1)}" y="${(mark.labelY + 4).toFixed(1)}" text-anchor="${mark.anchor}" font-size="12" fill="#1b1b1b">${escapeHtml(mark.label)}</text>
    </g>`;
  }).join("");

  let offMarkup = "";
  if (selected.offTarget) {
    const y = yOf(target.heightIn) - 2;
    const label = `${formatRangeNumber(selected.offTarget.range)} ${distanceUnit} off target`;
    offMarkup = `<g class="off-target-mark">
      ${svgTitle(`${label}: drop ${formatDropCallout(selected.offTarget.drop, dropUnit)}`)}
      <polygon points="${poaX.toFixed(1)},${(y + 8).toFixed(1)} ${(poaX - 5).toFixed(1)},${y.toFixed(1)} ${(poaX + 5).toFixed(1)},${y.toFixed(1)}" fill="#7a1f1f"></polygon>
      <text x="10" y="${(height - 26).toFixed(1)}" font-size="11" fill="#7a1f1f">${escapeHtml(label)}</text>
    </g>`;
  }

  const zeroRange = Number(options.zeroRange);
  const title = Number.isFinite(zeroRange)
    ? `${formatRangeNumber(zeroRange)} ${distanceUnit} Zero`
    : "Target impact";
  const windNote = includeWind
    ? (options.windIsZero ? "Wind is 0, so impacts stay on the centerline." : "Impacts include calculated wind drift.")
    : "Centerline impacts, vertical drop only.";
  const presetLabel = targetPresetLabel(target.id, distanceUnit);
  const summary = `${presetLabel}. ${title}. ${plotted.length} impact marks. ${windNote} Group size ${groupMoa > 0 ? `${groupMoa} MOA` : "off"}. Point of aim is the vital-zone center.`;

  return `<svg class="target-impact-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="group" aria-label="${escapeHtml(summary)}">
    ${svgTitle(summary)}
    <rect x="0" y="0" width="${width}" height="${height}" fill="#f7f4ee"></rect>
    <text x="${(width / 2).toFixed(1)}" y="24" text-anchor="middle" font-size="18" font-weight="700" fill="#1b1b1b">${escapeHtml(title)}</text>
    ${target.id === "uspsa" ? uspsaMarkup(xOf, yOf, scale) : idpaMarkup(xOf, yOf, scale)}
    <circle cx="${poaX.toFixed(1)}" cy="${poaY.toFixed(1)}" r="1.6" fill="#3b2a18"></circle>
    ${rings}
    ${leaders}
    ${dots}
    ${offMarkup}
    <text x="${(width / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="11" fill="#444">${escapeHtml(windNote)}</text>
  </svg>`;
}

export function targetImpactSummary(rows, options = {}) {
  const selected = selectImpactMarks(rows, options);
  return {
    count: selected.marks.length,
    labels: selected.marks.map((mark) => impactLabel(mark, options.distanceUnit || "yd")),
    farZeroRange: selected.farZeroRange,
    offTarget: selected.offTarget,
  };
}
