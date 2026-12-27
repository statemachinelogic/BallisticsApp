import { ESTIMATE_STATEMENT, OMISSION_STATEMENT, ENERGY_STATEMENT, HEADWIND_STATEMENT } from "../engine/constants.js";
import { formatCoordinates } from "./weather.js";
import { buildTargetImpactModel, targetImpactCsvRows, targetImpactXlsxRows } from "./target-card.js";

export function omissionForExport(result) {
  return result?.omissionStatement || OMISSION_STATEMENT;
}

export function resultHasLateralHold(result) {
  const wind = Number(result?.provenance?.resolvedInputs?.windSpeedMps) > 0;
  return wind || Boolean(result?.spinDrift) || Boolean(result?.coriolis)
    || Boolean(result?.provenance?.spinDriftEnabled) || Boolean(result?.provenance?.coriolisEnabled);
}

export function lateralHoldExportLabel(result) {
  const wind = Number(result?.provenance?.resolvedInputs?.windSpeedMps) > 0;
  const spin = Boolean(result?.spinDrift) || Boolean(result?.provenance?.spinDriftEnabled);
  const coriolis = Boolean(result?.coriolis) || Boolean(result?.provenance?.coriolisEnabled);
  if (wind && (spin || coriolis)) return "lateral";
  if (!wind && spin && !coriolis) return "spin_drift";
  if (!wind && (spin || coriolis)) return "lateral";
  return "wind";
}

export function csvEscape(value) {
  let text = value == null ? "" : String(value);
  const trimmed = text.trimStart();
  const isSafeNumber = /^-?\d+(\.\d+)?$/.test(trimmed);
  if (!isSafeNumber && (/^[=+\-@\t\r]/.test(trimmed) || /^[\t\r]/.test(text))) {
    text = `'${text}`;
  }
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function locationForExport(result, options) {
  if (options.omitLocation) return { place: "", coordinates: "" };
  const weather = result.weather || {};
  const place = weather.placeName || "";
  if (options.omitCoordinates) return { place, coordinates: "" };
  if (weather.latitude == null) return { place, coordinates: "" };
  return { place, coordinates: formatCoordinates(weather.latitude, weather.longitude) };
}

export function exportHeaderLines(result, options = {}) {
  const loc = locationForExport(result, options);
  const p = result.provenance;
  const a = result.atmosphere;
  return [
    ["statement", ESTIMATE_STATEMENT],
    ["omission", omissionForExport(result)],
    ["energy", ENERGY_STATEMENT],
    ["headwind", HEADWIND_STATEMENT],
    ["engine_version", result.engineVersion],
    ["model", result.modelName],
    ["drag_model", result.dragModel],
    ["drag_table", `${result.dragTableId} ${result.dragTableVersion}`],
    ["bc_reference_note", result.bcReferenceNote],
    ["atmosphere_model", result.atmosphereModel],
    ["atmosphere_mode", result.atmosphereMode],
    ["atmosphere_label", result.atmosphereLabel],
    ["integration", `${result.integrationMethod}, fixed step ${result.integrationStepS} s`],
    ["timestamp", result.timestamp],
    ["rifle", p.resolvedInputs.rifleName],
    ["ammunition", p.resolvedInputs.ammunitionName],
    ["zero_range_m", p.resolvedInputs.zeroRangeM],
    ["sight_height_m", p.resolvedInputs.sightHeightM],
    ["zero_height_m", p.resolvedInputs.zeroHeightM],
    ["diameter_m", p.resolvedInputs.bulletDiameterM],
    ["mass_kg", p.resolvedInputs.bulletMassKg],
    ["bc", p.resolvedInputs.ballisticCoefficient],
    ["bc_reference", p.bcReference || p.resolvedInputs.bcReference || "icao"],
    ["muzzle_velocity_mps", p.resolvedInputs.muzzleVelocityMps],
    ["max_range_m", p.resolvedInputs.maxRangeM],
    ["step_m", p.resolvedInputs.stepM],
    ["shooting_angle_deg", p.resolvedInputs.shootingAngleDeg],
    ["distance_basis", p.resolvedInputs.distanceBasis],
    ["angular_unit", p.resolvedInputs.angularUnit],
    ["wind_speed_mps", p.resolvedInputs.windSpeedMps],
    ["wind_direction_deg", p.resolvedInputs.windDirectionDeg],
    ["temperature_k", a.temperatureK],
    ["humidity_percent", a.humidityPercent],
    ["station_pressure_pa", a.stationPressurePa],
    ["sea_level_pressure_pa", a.seaLevelPressurePa ?? ""],
    ["conversion_applied", a.conversionApplied],
    ["density_kg_m3", a.densityKgM3],
    ["speed_of_sound_mps", a.speedOfSoundMps],
    ["density_altitude_m", a.densityAltitudeM],
    ["zero_drop_m", result.zero.dropM],
    ["zero_confirmed", result.zero.confirmed],
    ["launch_angle_rad", result.zero.launchAngleRad],
    ["defaults_used", (p.defaultsUsed || []).join("; ")],
    ["weather_source", result.weather?.source || result.atmosphereMode],
    ["weather_provider", result.weather?.provider || ""],
    ["weather_place", loc.place],
    ["weather_coordinates", loc.coordinates],
    ["weather_fetch_time", result.weather?.fetchedAtIso || ""],
    ["display_units", JSON.stringify(p.displayUnits || {})],
    ["truing", result.truingProvenance || ""],
  ];
}

export function targetImpactModelForExport(result, options = {}) {
  const loc = locationForExport(result, options);
  return buildTargetImpactModel(result, {
    ...(options.targetImpact || {}),
    omitLocation: Boolean(options.omitLocation),
    omitCoordinates: Boolean(options.omitCoordinates),
    place: loc.place,
    coordinates: loc.coordinates,
  });
}

export function buildCsv(result, displayRows, options = {}) {
  const lines = [];
  for (const [key, value] of exportHeaderLines(result, options)) {
    lines.push(`${csvEscape(key)},${csvEscape(value)}`);
  }
  for (const [key, value] of targetImpactCsvRows(targetImpactModelForExport(result, options))) {
    lines.push(`${csvEscape(key)},${csvEscape(value)}`);
  }
  lines.push("");
  const lateral = resultHasLateralHold(result);
  const lateralLabel = lateralHoldExportLabel(result);
  const headers = [
    `range_${result.displayUnits.distanceUnit}`,
    `drop_${result.displayUnits.dropUnit}`,
    `come_up_${result.angularUnit}`,
    `elev_clicks`,
    ...(lateral ? [`${lateralLabel}_hold_${result.angularUnit}`, `${lateralLabel}_clicks`] : []),
    `velocity_${result.displayUnits.velocityUnit}`,
    `energy_${result.displayUnits.energyUnit}`,
    "time_of_flight_s",
    "zero_row",
  ];
  lines.push(headers.join(","));
  for (const row of displayRows) {
    const cols = [row.range, row.drop, row.elevation, row.elevationClicks || ""];
    if (lateral) cols.push(row.windHold, row.windClicks || "");
    cols.push(row.velocity, row.energy, row.timeS, row.isZeroRow ? "zero" : "");
    lines.push(cols.map(csvEscape).join(","));
  }
  return lines.join("\n");
}

export function pdfSafe(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7E]/g, "?");
}

function wrapPdfLine(line, width = 100) {
  const safe = pdfSafe(line);
  if (safe.length <= width) return [safe];
  const out = [];
  let rest = safe;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(" ", width);
    if (cut < 20) cut = width;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

function pdfEscape(text) {
  return String(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export function buildPdf(result, displayRows, options = {}) {
  const header = exportHeaderLines(result, options);
  const lateral = resultHasLateralHold(result);
  const lateralLabel = lateralHoldExportLabel(result);
  const du = result.displayUnits?.distanceUnit || "";
  const dropU = result.displayUnits?.dropUnit || "";
  const vu = result.displayUnits?.velocityUnit || "";
  const eu = result.displayUnits?.energyUnit || "";
  const holdTitle = lateralLabel === "spin_drift" ? "SpinDrift" : lateralLabel === "lateral" ? "Lateral" : "Wind";
  const lines = [
    "Trajectory calculator range card",
    ESTIMATE_STATEMENT,
    omissionForExport(result),
    ENERGY_STATEMENT,
    HEADWIND_STATEMENT,
    "",
    ...header.map(([k, v]) => `${k}: ${v}`),
    "",
    lateral
      ? `Range(${du}) Drop(${dropU}) Come-up(${result.angularUnit}) ElevClicks ${holdTitle}(${result.angularUnit}) ${holdTitle}Clicks Vel(${vu}) Energy(${eu}) TOF(s)`
      : `Range(${du}) Drop(${dropU}) Come-up(${result.angularUnit}) ElevClicks Vel(${vu}) Energy(${eu}) TOF(s)`,
  ];
  for (const row of displayRows) {
    const mark = row.isZeroRow ? (row.zeroLabel ? ` ${row.zeroLabel}` : " ZERO") : "";
    lines.push(
      lateral
        ? `${row.range}  ${row.drop}  ${row.elevation}  ${row.elevationClicks || ""}  ${row.windHold}  ${row.windClicks || ""}  ${row.velocity}  ${row.energy}  ${row.timeS}${mark}`
        : `${row.range}  ${row.drop}  ${row.elevation}  ${row.elevationClicks || ""}  ${row.velocity}  ${row.energy}  ${row.timeS}${mark}`,
    );
  }

  const wrapped = lines.flatMap((line) => wrapPdfLine(line));
  const pages = [];
  const perPage = 48;
  for (let i = 0; i < wrapped.length; i += perPage) pages.push(wrapped.slice(i, i + perPage));

  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const fontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const pageIds = [];
  const contentIds = [];
  for (const page of pages) {
    const content = ["BT /F1 9 Tf 40 760 Td 12 TL"];
    page.forEach((line, idx) => {
      content.push(`${idx === 0 ? "" : "T* "}(${pdfEscape(line)}) Tj`);
    });
    content.push("ET");
    const stream = content.join("\n");
    contentIds.push(add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
  }
  const pagesId = objects.length + pages.length + 1;
  for (let i = 0; i < pages.length; i += 1) {
    pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Contents ${contentIds[i]} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`));
  }
  const pagesObj = add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

function crc32(bytes) {
  let crc = ~0;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function zipStore(files) {
  const encoder = new TextEncoder();
  const chunks = [];
  const centrals = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(8, 0, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    chunks.push(local, data);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  for (const central of centrals) {
    out.set(central, pos);
    pos += central.length;
  }
  out.set(end, pos);
  return out;
}

function xmlEscape(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sheetXml(rows) {
  const body = rows.map((row, r) => {
    const cells = row.map((value, c) => {
      const col = String.fromCharCode(65 + c);
      return `<c r="${col}${r + 1}" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`;
    }).join("");
    return `<row r="${r + 1}">${cells}</row>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

export function buildXlsx(result, displayRows, options = {}) {
  const header = exportHeaderLines(result, options);
  const lateral = resultHasLateralHold(result);
  const lateralLabel = lateralHoldExportLabel(result);
  const table = [[
    `range_${result.displayUnits.distanceUnit}`,
    `drop_${result.displayUnits.dropUnit}`,
    `come_up_${result.angularUnit}`,
    "elev_clicks",
    ...(lateral ? [`${lateralLabel}_hold_${result.angularUnit}`, `${lateralLabel}_clicks`] : []),
    `velocity_${result.displayUnits.velocityUnit}`,
    `energy_${result.displayUnits.energyUnit}`,
    "time_of_flight_s",
    "zero_row",
  ]];
  for (const row of displayRows) {
    const cols = [row.range, row.drop, row.elevation, row.elevationClicks || ""];
    if (lateral) cols.push(row.windHold, row.windClicks || "");
    cols.push(row.velocity, row.energy, row.timeS, row.isZeroRow ? "zero" : "");
    table.push(cols);
  }
  const targetSheet = targetImpactXlsxRows(targetImpactModelForExport(result, options));
  const files = [
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Inputs" sheetId="1" r:id="rId1"/><sheet name="Table" sheetId="2" r:id="rId2"/><sheet name="TargetImpact" sheetId="3" r:id="rId3"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/></Relationships>` },
    { name: "xl/worksheets/sheet1.xml", data: sheetXml([["field", "value"], ...header]) },
    { name: "xl/worksheets/sheet2.xml", data: sheetXml(table) },
    { name: "xl/worksheets/sheet3.xml", data: sheetXml(targetSheet) },
  ];
  return zipStore(files);
}

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
