import { locationForExport, omissionForExport } from "./export.js";

function xml(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function wrapWords(text, width = 52) {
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

export function pocketHoldHeader(result, form = {}) {
  const wind = Number(form.windSpeed) > 0;
  const spin = Boolean(result?.spinDrift);
  const coriolis = Boolean(result?.coriolis);
  if (wind) return "Wind / clk";
  if (spin && coriolis) return "ELR / clk";
  if (spin) return "Spin / clk";
  if (coriolis) return "ELR / clk";
  return "Wind / clk";
}

export function pocketDopeRows(displayRows) {
  return (displayRows || []).map((row) => ({
    range: row.range,
    elev: row.elevation,
    elevClicks: row.elevationClicks || "0",
    wind: row.windHold || "—",
    windClicks: row.windClicks || "—",
    velocity: row.velocity,
    mach: row.mach == null ? "" : Number(row.mach).toFixed(2),
    zero: Boolean(row.isZeroRow),
  }));
}

export function buildPocketDopeSvg(result, displayRows, options = {}) {
  const rows = pocketDopeRows(displayRows);
  const form = result.displayForm || {};
  const loc = locationForExport(result, options);
  const width = 360;
  const rowH = 16;
  const omissionLines = wrapWords(omissionForExport(result), 54);
  const truingLines = wrapWords(result.truingProvenance || "", 54);
  const headerH = 108;
  const footerH = 16 + omissionLines.length * 12 + truingLines.length * 12;
  const height = headerH + 22 + rows.length * rowH + footerH;
  const title = form.ammunitionName || form.rifleName || "Pocket DOPE";
  const mvUnit = form.velocityUnit === "mps" ? "m/s" : form.velocityUnit === "fps" ? "ft/s" : (form.velocityUnit || "");
  const holdHeader = pocketHoldHeader(result, form);
  const lines = rows.map((row, i) => {
    const y = headerH + 34 + i * rowH;
    const weight = row.zero ? "700" : "400";
    const velMach = row.mach ? `${row.velocity} / ${row.mach}` : row.velocity;
    return `<text x="10" y="${y}" font-size="11" font-weight="${weight}" font-family="ui-monospace, monospace">${xml(row.range)}</text>
      <text x="62" y="${y}" font-size="11" font-weight="${weight}" font-family="ui-monospace, monospace">${xml(row.elev)} / ${xml(row.elevClicks)}</text>
      <text x="155" y="${y}" font-size="11" font-weight="${weight}" font-family="ui-monospace, monospace">${xml(row.wind)} / ${xml(row.windClicks)}</text>
      <text x="250" y="${y}" font-size="11" font-weight="${weight}" font-family="ui-monospace, monospace">${xml(velMach)}</text>`;
  }).join("");

  const locationLine = options.omitLocation
    ? ""
    : `<text x="10" y="92" font-size="10" fill="#444">${xml([loc.place, loc.coordinates].filter(Boolean).join(" · "))}</text>`;

  const footerStart = headerH + 34 + rows.length * rowH + 8;
  const footer = [...omissionLines, ...truingLines].map((line, i) =>
    `<text x="10" y="${footerStart + i * 12}" font-size="9" fill="#444" font-family="sans-serif">${xml(line)}</text>`
  ).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" class="pocket-dope" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Pocket DOPE card">
    <rect width="${width}" height="${height}" fill="#fff" stroke="#1b1b1b"/>
    <text x="10" y="20" font-size="14" font-weight="700" font-family="sans-serif">Pocket DOPE</text>
    <text x="10" y="36" font-size="11" font-family="sans-serif">${xml(title)}</text>
    <text x="10" y="50" font-size="10" fill="#444" font-family="sans-serif">Zero ${xml(form.zeroRange || "")} ${xml(form.distanceUnit || "")} · BC ${xml(form.bc || "")} ${xml(form.dragModel || "")} · ${xml(form.bcReference === "asm" || result.bcReference === "asm" ? "ASM / Metro" : "ICAO")} · MV ${xml(form.mv || "")} ${xml(mvUnit)}</text>
    <text x="10" y="64" font-size="10" fill="#444" font-family="sans-serif">${xml(result.angularUnit || form.angularUnit || "MOA")} · calculated estimates,</text>
    <text x="10" y="78" font-size="10" fill="#444" font-family="sans-serif">not a firing solution.</text>
    ${locationLine}
    <text x="10" y="${headerH + 16}" font-size="10" font-weight="700" font-family="sans-serif">Range</text>
    <text x="62" y="${headerH + 16}" font-size="10" font-weight="700" font-family="sans-serif">Elev / clk</text>
    <text x="155" y="${headerH + 16}" font-size="10" font-weight="700" font-family="sans-serif">${xml(holdHeader)}</text>
    <text x="250" y="${headerH + 16}" font-size="10" font-weight="700" font-family="sans-serif">Vel / Mach</text>
    ${lines}
    ${footer}
  </svg>`;
}

export function buildPocketDopeHtml(result, displayRows, options = {}) {
  const svg = buildPocketDopeSvg(result, displayRows, options);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Pocket DOPE</title>
    <style>
      body { margin: 0; font-family: sans-serif; }
      .card { width: 3.4in; }
      @media print { body { margin: 0.2in; } }
    </style></head><body><div class="card">${svg}</div></body></html>`;
}
