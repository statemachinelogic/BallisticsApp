import { ESTIMATE_STATEMENT, OMISSION_STATEMENT } from "../engine/constants.js";
import { fromMeters } from "../engine/units.js";
import { escapeHtml } from "./escape.js";
import { formatAngle, formatDensityAltitude, formatDrop, formatVelocity } from "./format.js";
import {
  formatRangeNumber,
  impactLabel,
  interpolateRow,
  selectImpactMarks,
  targetById,
  targetImpactSvg,
  targetPresetLabel,
} from "./target-impact.js";

const WINDOWS_RESERVED_NAMES = new Set([
  "CON", "PRN", "AUX", "NUL",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);

const FONT_FAMILY = "Segoe UI, sans-serif";

export function groupRingLabel(groupMoa) {
  const moa = Number(groupMoa) || 0;
  if (moa === 1 || moa === 2 || moa === 3) return `${moa} MOA`;
  return "Off";
}

export function windModeLabel(includeWind) {
  return includeWind ? "Wind drift" : "Centerline";
}

export function sanitizeTargetFilenamePart(value) {
  if (value == null) return "";
  let text = String(value).replace(/[\u0000-\u001f\u007f]/g, "");
  text = text.replace(/[\\/:*?"<>|]/g, "-");
  text = text.replace(/\s+/g, "-");
  text = text.replace(/\p{Cf}/gu, "");
  text = text.replace(/[^A-Za-z0-9._-]+/g, "-");
  text = text.replace(/-+/g, "-");
  text = text.replace(/^[.\s-]+|[.\s-]+$/g, "");
  if (!text) return "";
  if (WINDOWS_RESERVED_NAMES.has(text.toUpperCase())) return `target-${text}`;
  return text.slice(0, 40);
}

export function targetImpactFilename(options = {}, extension = "svg") {
  const preset = options.targetId === "uspsa" ? "uspsa" : "idpa";
  const range = sanitizeTargetFilenamePart(formatRangeNumber(Number(options.zeroRange)) || "zero") || "zero";
  const unit = sanitizeTargetFilenamePart(options.distanceUnit || "yd") || "yd";
  const ext = extension === "png" ? "png" : "svg";
  return `target-impact-${preset}-${range}${unit}.${ext}`;
}

export function impactRowsFromResult(result, distanceUnit = "yd", dropUnit = "in") {
  return (result?.rows || []).map((row) => ({
    range: fromMeters(row.rangeM, distanceUnit),
    drop: dropUnit === "cm" ? row.dropM / 0.01 : row.dropM / 0.0254,
    wind: dropUnit === "cm" ? (row.lateralM || 0) / 0.01 : (row.lateralM || 0) / 0.0254,
    elevation: row.elevation,
    windHold: row.windHold,
    velocityMps: row.velocityMps,
    rangeM: row.rangeM,
  }));
}

function interpolateNumeric(rows, range, key) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  if (range <= rows[0].range) return rows[0][key];
  if (range >= rows[rows.length - 1].range) return rows[rows.length - 1][key];
  for (let i = 1; i < rows.length; i += 1) {
    const a = rows[i - 1];
    const b = rows[i];
    if (range > b.range) continue;
    const span = b.range - a.range || 1;
    const t = (range - a.range) / span;
    const av = Number(a[key]);
    const bv = Number(b[key]);
    if (!Number.isFinite(av) && !Number.isFinite(bv)) return null;
    if (!Number.isFinite(av)) return bv;
    if (!Number.isFinite(bv)) return av;
    return av + (bv - av) * t;
  }
  return rows[rows.length - 1][key];
}

function resolvedUnits(result = {}, options = {}) {
  const form = result.displayForm || {};
  const display = result.displayUnits || {};
  return {
    distanceUnit: options.distanceUnit || form.distanceUnit || display.distanceUnit || "yd",
    dropUnit: options.dropUnit || form.sightUnit || display.dropUnit || "in",
    angularUnit: options.angularUnit || form.angularUnit || display.angularUnit || result.angularUnit || "MOA",
    velocityUnit: options.velocityUnit || form.velocityUnit || display.velocityUnit || "fps",
  };
}

function resolvedZeroRange(result = {}, options = {}, distanceUnit = "yd") {
  if (Number.isFinite(Number(options.zeroRange))) return Number(options.zeroRange);
  const formZero = Number(result.displayForm?.zeroRange);
  if (Number.isFinite(formZero)) return formZero;
  const zeroM = Number(result.provenance?.resolvedInputs?.zeroRangeM);
  if (Number.isFinite(zeroM)) return fromMeters(zeroM, distanceUnit);
  return 0;
}

function resolvedSightHeight(result = {}, options = {}, dropUnit = "in") {
  if (Number.isFinite(Number(options.sightHeight))) return Number(options.sightHeight);
  const formSight = Number(result.displayForm?.sightHeight);
  if (Number.isFinite(formSight)) return formSight;
  const sightM = Number(result.provenance?.resolvedInputs?.sightHeightM);
  if (Number.isFinite(sightM)) return dropUnit === "cm" ? sightM / 0.01 : sightM / 0.0254;
  return 0;
}

function resolvedMaxRange(result = {}, options = {}, rows = []) {
  if (Number.isFinite(Number(options.maxRange))) return Number(options.maxRange);
  const formMax = Number(result.displayForm?.maxRange);
  if (Number.isFinite(formMax)) return formMax;
  return Math.max(0, ...rows.map((row) => Number(row.range) || 0));
}

export function atmosphereSummaryForCard(result = {}, options = {}) {
  const parts = [];
  if (result.atmosphereLabel) parts.push(result.atmosphereLabel);
  if (result.atmosphere?.densityKgM3 != null) {
    parts.push(`density ${Number(result.atmosphere.densityKgM3).toFixed(3)} kg/m³`);
  }
  if (result.atmosphere?.densityAltitudeM != null) {
    const distanceUnit = options.distanceUnit || result.displayForm?.distanceUnit || result.displayUnits?.distanceUnit || "yd";
    parts.push(`DA ${formatDensityAltitude(result.atmosphere.densityAltitudeM, distanceUnit).replace(" ", "\u00a0")}`);
  }
  if (!options.omitLocation && options.place) parts.push(options.place);
  if (!options.omitLocation && !options.omitCoordinates && options.coordinates) parts.push(options.coordinates);
  return parts.filter(Boolean).join(" · ");
}

function loadLine(result = {}, options = {}) {
  const form = result.displayForm || {};
  const rifle = String(options.rifleName ?? form.rifleName ?? "").trim();
  const ammo = String(options.ammunitionName ?? form.ammunitionName ?? "").trim();
  if (rifle && ammo) return `${rifle} · ${ammo}`;
  return rifle || ammo || "";
}

function ballisticLine(result = {}, options = {}) {
  const form = result.displayForm || {};
  const drag = options.dragModel || form.dragModel || result.dragModel || "";
  const bc = options.bc ?? form.bc ?? result.provenance?.resolvedInputs?.ballisticCoefficient ?? "";
  const mv = options.mv ?? form.mv ?? "";
  const velocityUnit = options.velocityUnit || form.velocityUnit || result.displayUnits?.velocityUnit || "";
  const mvUnit = velocityUnit === "mps" ? "m/s" : velocityUnit === "fps" ? "ft/s" : velocityUnit;
  const bits = [];
  if (drag) bits.push(String(drag));
  if (bc !== "" && bc != null) bits.push(`BC ${bc}`);
  if (mv !== "" && mv != null) bits.push(`MV ${mv}${mvUnit ? ` ${mvUnit}` : ""}`);
  return bits.join(" · ");
}

function zeroLine(model) {
  const unit = model.distanceUnit;
  const zero = `${formatRangeNumber(model.zeroRange)} ${unit}`;
  if (model.farZeroRange != null) {
    return `${zero} / far zero ${formatRangeNumber(model.farZeroRange)} ${unit}`;
  }
  return zero;
}

function markNote(mark, distanceUnit) {
  if (mark.kind === "zero") {
    if (mark.farZeroRange != null) {
      return `Zero / far ${formatRangeNumber(mark.farZeroRange)} ${distanceUnit}`;
    }
    return "Zero";
  }
  if (mark.kind === "apex") return "Apex";
  return "";
}

function formatHold(elevation, windHold, angularUnit, includeWind) {
  if (!Number.isFinite(Number(elevation))) return "";
  const comeUp = `${formatAngle(Number(elevation))} ${angularUnit}`;
  if (!includeWind || windHold == null || !Number.isFinite(Number(windHold))) return comeUp;
  const hold = Number(windHold);
  const dir = Math.abs(hold) < 0.05 ? "" : hold < 0 ? " R" : " L";
  return `${comeUp} / ${formatAngle(Math.abs(hold))}${dir}`;
}

export function buildTargetImpactModel(result = {}, options = {}) {
  const units = resolvedUnits(result, options);
  const rows = Array.isArray(options.impactRows) && options.impactRows.length
    ? options.impactRows
    : impactRowsFromResult(result, units.distanceUnit, units.dropUnit);
  const targetId = options.targetId === "uspsa" ? "uspsa" : "idpa";
  const includeWind = Boolean(options.includeWind);
  const groupMoa = Number(options.groupMoa) || 0;
  const zeroRange = resolvedZeroRange(result, options, units.distanceUnit);
  const sightHeight = resolvedSightHeight(result, options, units.dropUnit);
  const maxRange = resolvedMaxRange(result, options, rows);
  const selected = selectImpactMarks(rows, {
    targetId,
    groupMoa,
    includeWind,
    distanceUnit: units.distanceUnit,
    dropUnit: units.dropUnit,
    zeroRange,
    maxRange,
    sightHeight,
  });
  const engineRows = impactRowsFromResult(result, units.distanceUnit, units.dropUnit);
  const holdRows = engineRows.length ? engineRows : rows;
  const marks = selected.marks.map((mark) => {
    const sample = interpolateRow(rows, mark.range) || mark;
    const elevation = interpolateNumeric(holdRows, mark.range, "elevation");
    const windHold = interpolateNumeric(holdRows, mark.range, "windHold");
    const velocityMps = interpolateNumeric(holdRows, mark.range, "velocityMps");
    return {
      range: mark.range,
      rangeLabel: `${formatRangeNumber(mark.range)} ${units.distanceUnit}`,
      drop: sample.drop,
      dropLabel: `${formatDropFromDisplay(sample.drop, units.dropUnit)} ${units.dropUnit}`,
      wind: includeWind ? (sample.wind || 0) : 0,
      windLabel: includeWind ? `${formatDropFromDisplay(sample.wind || 0, units.dropUnit)} ${units.dropUnit}` : "",
      holdLabel: formatHold(elevation, windHold, units.angularUnit, includeWind),
      velocityLabel: Number.isFinite(Number(velocityMps))
        ? `${formatVelocity(Number(velocityMps), units.velocityUnit)} ${units.velocityUnit === "mps" ? "m/s" : "ft/s"}`
        : "",
      note: markNote(mark, units.distanceUnit),
      kind: mark.kind,
      label: impactLabel(mark, units.distanceUnit),
    };
  });
  const target = targetById(targetId);
  return {
    ...units,
    targetId,
    presetLabel: targetPresetLabel(targetId, units.distanceUnit),
    groupMoa,
    groupRingLabel: groupRingLabel(groupMoa),
    includeWind,
    windModeLabel: windModeLabel(includeWind),
    zeroRange,
    farZeroRange: selected.farZeroRange,
    apexRange: selected.apexRange,
    offTargetRange: selected.offTarget ? selected.offTarget.range : null,
    offTargetThresholdIn: target.heightIn,
    loadLine: loadLine(result, options),
    ballisticLine: ballisticLine(result, { ...options, velocityUnit: units.velocityUnit }),
    atmosphereSummary: atmosphereSummaryForCard(result, { ...options, distanceUnit: units.distanceUnit }),
    estimateStatement: result.estimateStatement || ESTIMATE_STATEMENT,
    omissionStatement: result.omissionStatement || OMISSION_STATEMENT,
    marks,
    impactRows: rows,
    sightHeight,
    maxRange,
    windIsZero: options.windIsZero != null
      ? Boolean(options.windIsZero)
      : !(Number(result.displayForm?.windSpeed) > 0 || Number(result.provenance?.resolvedInputs?.windSpeedMps) > 0),
  };
}

function formatDropFromDisplay(drop, dropUnit) {
  const n = Number(drop);
  if (!Number.isFinite(n)) return "";
  return formatDrop(dropUnit === "cm" ? n * 0.01 : n * 0.0254, dropUnit);
}

export function targetImpactSvgOptions(model) {
  return {
    targetId: model.targetId,
    groupMoa: model.groupMoa,
    includeWind: model.includeWind,
    windIsZero: model.windIsZero,
    distanceUnit: model.distanceUnit,
    dropUnit: model.dropUnit,
    zeroRange: model.zeroRange,
    maxRange: model.maxRange,
    sightHeight: model.sightHeight,
  };
}

function wrapCardLine(text, width = 78) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let current = words[0];
  for (const word of words.slice(1)) {
    if (`${current} ${word}`.length <= width) current = `${current} ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

function headerLines(model) {
  const lines = [];
  if (model.ballisticLine) lines.push(model.ballisticLine);
  lines.push(`Zero ${zeroLine(model)}`);
  lines.push(`Target ${model.presetLabel}`);
  lines.push(`Group rings ${model.groupRingLabel} · Wind ${model.windModeLabel}`);
  if (model.atmosphereSummary) lines.push(model.atmosphereSummary);
  return lines.flatMap((line) => wrapCardLine(line, 96));
}

function footerLines(model) {
  return [
    ...wrapCardLine(model.estimateStatement, 96),
    ...wrapCardLine(model.omissionStatement, 96),
  ];
}

function extractSvgInner(svg) {
  return String(svg || "")
    .replace(/^<svg\b[^>]*>/, "")
    .replace(/<\/svg>\s*$/, "");
}

function svgViewBox(svg) {
  const match = String(svg || "").match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  return {
    width: match ? Number(match[1]) : 540,
    height: match ? Number(match[2]) : 612,
  };
}

function inlineSvgFonts(markup) {
  return String(markup || "").replace(/<text\b([^>]*)>/g, (full, attrs) => {
    if (/\bfont-family=/.test(attrs)) return full;
    return `<text font-family="${FONT_FAMILY}"${attrs}>`;
  });
}

export function standaloneTargetSvg(result, options = {}) {
  const model = options.model || buildTargetImpactModel(result, options);
  const silhouette = targetImpactSvg(model.impactRows, targetImpactSvgOptions(model));
  const box = svgViewBox(silhouette);
  const headers = headerLines(model);
  const footers = footerLines(model);
  const padX = 28;
  const padTop = 22;
  const headerLineH = 16;
  const headerH = padTop + 22 + headers.length * headerLineH + 10;
  const footerLineH = 14;
  const footerH = 18 + footers.length * footerLineH + 16;
  const width = Math.ceil(Math.max(box.width + padX * 2, 640));
  const height = Math.ceil(headerH + box.height + footerH);
  const svgX = ((width - box.width) / 2).toFixed(1);
  const title = model.loadLine || "Target impact card";
  const headerMarkup = headers.map((line, i) => {
    const y = padTop + 36 + i * headerLineH;
    return `<text x="${(width / 2).toFixed(1)}" y="${y}" text-anchor="middle" font-size="12" font-family="${FONT_FAMILY}" fill="#1b1b1b">${escapeHtml(line)}</text>`;
  }).join("");
  const footerStart = headerH + box.height + 18;
  const footerMarkup = footers.map((line, i) => {
    const y = footerStart + i * footerLineH;
    return `<text x="${(width / 2).toFixed(1)}" y="${y}" text-anchor="middle" font-size="10" font-family="${FONT_FAMILY}" fill="#444">${escapeHtml(line)}</text>`;
  }).join("");
  const inner = inlineSvgFonts(extractSvgInner(silhouette))
    .replace(/\s+tabindex="[^"]*"/g, "")
    .replace(/\s+role="group"/g, "");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(`${title}. ${model.presetLabel}. ${zeroLine(model)}`)}">
  <rect x="0" y="0" width="${width}" height="${height}" fill="#f7f4ee"></rect>
  <rect x="10" y="10" width="${width - 20}" height="${height - 20}" fill="#fffdf8" stroke="#c8c8c8" stroke-width="1"></rect>
  <text x="${(width / 2).toFixed(1)}" y="${padTop + 16}" text-anchor="middle" font-size="18" font-weight="700" font-family="${FONT_FAMILY}" fill="#1b1b1b">${escapeHtml(title)}</text>
  ${headerMarkup}
  <g transform="translate(${svgX} ${headerH})">
    ${inner}
  </g>
  ${footerMarkup}
</svg>`;
}

function printMetaRows(model) {
  const rows = [
    ["Rifle / load", model.loadLine || "(none)"],
    ["Drag / BC / MV", model.ballisticLine || "(none)"],
    ["Zero", zeroLine(model)],
    ["Target preset", model.presetLabel],
    ["Group rings", model.groupRingLabel],
    ["Wind mode", model.windModeLabel],
    ["Atmosphere", model.atmosphereSummary || "(none)"],
  ];
  if (model.apexRange != null) rows.push(["Apex", `${formatRangeNumber(model.apexRange)} ${model.distanceUnit}`]);
  if (model.offTargetRange != null) {
    rows.push(["First off-target", `${formatRangeNumber(model.offTargetRange)} ${model.distanceUnit}`]);
  }
  return rows.map(([label, value]) => `<div class="target-print-meta-row"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("");
}

function printMarkTable(model) {
  const wind = model.includeWind;
  const headers = [
    `Range (${model.distanceUnit})`,
    `Drop (${model.dropUnit})`,
    ...(wind ? [`Wind / lateral (${model.dropUnit})`] : []),
    `Hold (${model.angularUnit})`,
    "Velocity",
    "Zone / note",
  ];
  const body = model.marks.map((mark) => {
    const cells = [
      mark.rangeLabel,
      mark.dropLabel,
      ...(wind ? [mark.windLabel] : []),
      mark.holdLabel,
      mark.velocityLabel,
      mark.note,
    ];
    return `<tr>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`;
  }).join("");
  return `<table class="target-print-table">
    <thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

export function targetPrintCardHtml(result, options = {}) {
  const model = options.model || buildTargetImpactModel(result, options);
  const svg = targetImpactSvg(model.impactRows, targetImpactSvgOptions(model));
  return `<article class="target-print-card">
    <h2>Target impact card</h2>
    <dl class="target-print-meta">${printMetaRows(model)}</dl>
    <div class="target-print-svg">${svg}</div>
    ${printMarkTable(model)}
    <p class="disclaimer">${escapeHtml(model.estimateStatement)} ${escapeHtml(model.omissionStatement)}</p>
  </article>`;
}

export function targetImpactCsvRows(model) {
  const far = model.farZeroRange == null ? "" : `${formatRangeNumber(model.farZeroRange)} ${model.distanceUnit}`;
  const apex = model.apexRange == null ? "" : `${formatRangeNumber(model.apexRange)} ${model.distanceUnit}`;
  const off = model.offTargetRange == null ? "" : `${formatRangeNumber(model.offTargetRange)} ${model.distanceUnit}`;
  return [
    ["target_impact_preset", model.targetId.toUpperCase()],
    ["target_impact_load", model.loadLine],
    ["target_impact_dimensions", model.presetLabel],
    ["target_impact_group_rings", model.groupRingLabel],
    ["target_impact_wind_mode", model.windModeLabel],
    ["target_impact_zero", `${formatRangeNumber(model.zeroRange)} ${model.distanceUnit}`],
    ["target_impact_far_zero", far],
    ["target_impact_apex", apex],
    ["target_impact_off_target", off],
    ["target_impact_off_target_threshold", `${model.offTargetThresholdIn.toFixed(2)} in target height`],
    ["target_impact_mark_count", String(model.marks.length)],
    ["target_impact_marks", model.marks.map((mark) => mark.label).join("; ")],
  ];
}

export function targetImpactXlsxRows(model) {
  const rows = [
    ["Target Impact"],
    ["setting", "value"],
    ["preset", model.targetId.toUpperCase()],
    ["dimensions", model.presetLabel],
    ["group_rings", model.groupRingLabel],
    ["wind_mode", model.windModeLabel],
    ["near_zero", `${formatRangeNumber(model.zeroRange)} ${model.distanceUnit}`],
    ["far_zero", model.farZeroRange == null ? "" : `${formatRangeNumber(model.farZeroRange)} ${model.distanceUnit}`],
    ["apex", model.apexRange == null ? "" : `${formatRangeNumber(model.apexRange)} ${model.distanceUnit}`],
    ["first_off_target", model.offTargetRange == null ? "" : `${formatRangeNumber(model.offTargetRange)} ${model.distanceUnit}`],
    ["off_target_threshold", `${model.offTargetThresholdIn.toFixed(2)} in target height`],
    ["rifle_load", model.loadLine],
    ["drag_bc_mv", model.ballisticLine],
    ["atmosphere", model.atmosphereSummary],
    [],
    [
      `range_${model.distanceUnit}`,
      `drop_${model.dropUnit}`,
      ...(model.includeWind ? [`wind_${model.dropUnit}`] : []),
      `hold_${model.angularUnit}`,
      "velocity",
      "zone_note",
    ],
  ];
  for (const mark of model.marks) {
    rows.push([
      formatRangeNumber(mark.range),
      formatDropFromDisplay(mark.drop, model.dropUnit),
      ...(model.includeWind ? [formatDropFromDisplay(mark.wind || 0, model.dropUnit)] : []),
      mark.holdLabel,
      mark.velocityLabel,
      mark.note,
    ]);
  }
  rows.push([]);
  rows.push(["statement", model.estimateStatement]);
  rows.push(["omission", model.omissionStatement]);
  return rows;
}

export function rasterizeSvgToPng(svg, scale = 2) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const width = Math.max(1, img.width || 640);
        const height = Math.max(1, img.height || 800);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#f7f4ee";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((png) => {
          URL.revokeObjectURL(url);
          if (png) resolve(png);
          else reject(new Error("PNG rasterize failed"));
        }, "image/png");
      } catch (error) {
        URL.revokeObjectURL(url);
        reject(error);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("SVG image failed to load"));
    };
    img.src = url;
  });
}
