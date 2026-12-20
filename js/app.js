import { calculateTrajectory } from "../engine/index.js";
import {
  fromKelvin,
  fromMeters,
  fromMps,
  fromPascal,
  toKg,
  toKelvin,
  toMeters,
  toMps,
  toPascal,
} from "../engine/units.js";
import {
  formatAngle,
  formatDensityAltitude,
  formatDrop,
  formatEnergy,
  formatRange,
  formatTof,
  formatVelocity,
  ROUNDING_STATEMENT,
} from "./format.js";
import { canCalculate, parseNumber, validateForm } from "./validate.js";
import { escapeHtml } from "./escape.js";
import { isCalculationInput, presetOverwrites, resolvedHumidityPercent } from "./form-units.js";
import { convertProfileToUnits, profileUnitsFromForm } from "./profiles.js";
import { clockFromDegrees, degreesFromClock, presetById } from "./presets.js";
import { trajectoryChartSvg } from "./chart.js";
import {
  clearLocalData,
  loadInputs,
  loadPlaces,
  loadProfiles,
  loadWeather,
  profileIsValid,
  saveInputs,
  savePlaces,
  saveProfiles,
  saveWeather,
} from "./storage.js";
import {
  failedFetchKeepsLast,
  fetchWeather,
  formatAge,
  isWeatherStale,
  searchPlaces,
  weatherAgeMs,
} from "./weather.js";
import { buildCsv, buildPdf, buildXlsx, downloadBlob } from "./export.js";

const $ = (id) => document.getElementById(id);
const storage = window.localStorage;

const state = {
  weatherCache: null,
  weatherConfirmed: false,
  lastResult: null,
  displayRows: [],
  corruptStorage: false,
  corruptProfile: false,
  selectedPlace: null,
  lastUnits: null,
  fetchError: "",
  exportStatus: "",
};

function field(id) {
  return $(id).value;
}

function readForm() {
  const atmosphereMode = field("atmosphereMode");
  const cache = state.weatherCache;
  const stale = atmosphereMode === "confirmed-fetch" && isWeatherStale(cache);
  return {
    rifleName: field("rifleName"),
    ammunitionName: field("ammunitionName"),
    distanceUnit: field("distanceUnit"),
    angularUnit: field("angularUnit"),
    velocityUnit: field("velocityUnit"),
    weightUnit: field("weightUnit"),
    caliberUnit: field("caliberUnit"),
    sightUnit: field("sightUnit"),
    tempUnit: field("tempUnit"),
    pressureUnit: field("pressureUnit"),
    windUnit: field("windUnit"),
    energyUnit: field("energyUnit"),
    altitudeUnit: field("altitudeUnit"),
    zeroRange: field("zeroRange"),
    sightHeight: field("sightHeight"),
    zeroHeight: field("zeroHeight"),
    caliber: field("caliber"),
    weight: field("weight"),
    dragModel: field("dragModel"),
    bc: field("bc"),
    mv: field("mv"),
    maxRange: field("maxRange"),
    step: field("step"),
    shootingAngle: field("shootingAngle"),
    distanceBasis: field("distanceBasis"),
    windSpeed: field("windSpeed"),
    windDirection: field("windDirection"),
    clickValue: field("clickValue"),
    loadPreset: field("loadPreset"),
    atmosphereMode: atmosphereMode === "confirmed-fetch" && !state.weatherConfirmed ? "fetched-unconfirmed" : atmosphereMode,
    temperature: field("temperature"),
    pressure: field("pressure"),
    pressureType: field("pressureType"),
    humidity: field("humidity"),
    altitude: field("altitude"),
    weatherStale: stale,
    staleAccepted: $("staleAccept").checked,
    corruptStorage: state.corruptStorage,
    corruptProfile: state.corruptProfile,
  };
}

function applyForm(form) {
  if (!form) return;
  for (const [key, value] of Object.entries(form)) {
    if (!$(key) || value == null) continue;
    if (key === "atmosphereMode" && value === "fetched-unconfirmed") {
      $(key).value = "confirmed-fetch";
    } else {
      $(key).value = value;
    }
  }
}

function currentUnits() {
  return {
    distanceUnit: field("distanceUnit"),
    velocityUnit: field("velocityUnit"),
    weightUnit: field("weightUnit"),
    caliberUnit: field("caliberUnit"),
    sightUnit: field("sightUnit"),
    tempUnit: field("tempUnit"),
    pressureUnit: field("pressureUnit"),
    windUnit: field("windUnit"),
    altitudeUnit: field("altitudeUnit"),
  };
}

function convertNumber(id, converter) {
  const raw = field(id);
  if (raw === "") return;
  const n = Number(raw);
  if (!Number.isFinite(n)) return;
  const converted = converter(n);
  $(id).value = String(Number(converted.toPrecision(8)));
}

function convertChangedUnits(prev, next, skip = new Set()) {
  if (!prev) return;
  if (prev.distanceUnit !== next.distanceUnit) {
    const conv = (v) => fromMeters(toMeters(v, prev.distanceUnit), next.distanceUnit);
    if (!skip.has("zeroRange")) convertNumber("zeroRange", conv);
    if (!skip.has("maxRange")) convertNumber("maxRange", conv);
    if (!skip.has("step")) convertNumber("step", conv);
  }
  if (prev.velocityUnit !== next.velocityUnit) {
    convertNumber("mv", (v) => fromMps(toMps(v, prev.velocityUnit), next.velocityUnit));
  }
  if (prev.weightUnit !== next.weightUnit) {
    convertNumber("weight", (v) => {
      const kg = toKg(v, prev.weightUnit);
      return next.weightUnit === "g" ? kg * 1000 : kg / 0.00006479891;
    });
  }
  if (prev.caliberUnit !== next.caliberUnit) {
    convertNumber("caliber", (v) => fromMeters(toMeters(v, prev.caliberUnit), next.caliberUnit));
  }
  if (prev.sightUnit !== next.sightUnit) {
    const conv = (v) => fromMeters(toMeters(v, prev.sightUnit), next.sightUnit);
    if (!skip.has("sightHeight")) convertNumber("sightHeight", conv);
    convertNumber("zeroHeight", conv);
  }
  if (prev.tempUnit !== next.tempUnit) {
    if (!skip.has("temperature")) convertNumber("temperature", (v) => fromKelvin(toKelvin(v, prev.tempUnit), next.tempUnit));
  }
  if (prev.pressureUnit !== next.pressureUnit) {
    if (!skip.has("pressure")) convertNumber("pressure", (v) => fromPascal(toPascal(v, prev.pressureUnit), next.pressureUnit));
  }
  if (prev.windUnit !== next.windUnit) {
    convertNumber("windSpeed", (v) => fromMps(toMps(v, prev.windUnit), next.windUnit));
  }
  if (prev.altitudeUnit !== next.altitudeUnit) {
    convertNumber("altitude", (v) => fromMeters(toMeters(v, prev.altitudeUnit), next.altitudeUnit));
  }
}

function applyPreset(preset) {
  if (preset === "us" || preset === "mixed") {
    $("distanceUnit").value = "yd";
    $("velocityUnit").value = "fps";
    $("weightUnit").value = "gr";
    $("caliberUnit").value = "in";
    $("sightUnit").value = "in";
    $("tempUnit").value = "F";
    $("pressureUnit").value = "inHg";
    $("windUnit").value = "mph";
    $("energyUnit").value = "ftlbf";
    $("altitudeUnit").value = "ft";
  } else if (preset === "metric") {
    $("distanceUnit").value = "m";
    $("velocityUnit").value = "mps";
    $("weightUnit").value = "g";
    $("caliberUnit").value = "mm";
    $("sightUnit").value = "cm";
    $("tempUnit").value = "C";
    $("pressureUnit").value = "hPa";
    $("windUnit").value = "mps";
    $("energyUnit").value = "J";
    $("altitudeUnit").value = "m";
  }
}

function syncUnitToggles() {
  const units = currentUnits();
  const metric = units.distanceUnit === "m" && units.sightUnit === "cm" && units.tempUnit === "C";
  const us = units.distanceUnit === "yd" && units.sightUnit === "in" && units.tempUnit === "F";
  $("presetUs").classList.toggle("is-active", us);
  $("presetMetric").classList.toggle("is-active", metric);
  $("angularMoa").classList.toggle("is-active", field("angularUnit") !== "MIL");
  $("angularMil").classList.toggle("is-active", field("angularUnit") === "MIL");
  $("unitPreset").value = metric ? "metric" : us ? "us" : "custom";
  syncClickOptions();
  syncUnitLabels();
}

const UNIT_LABELS = {
  yd: "yd", ft: "ft", m: "m",
  in: "in", cm: "cm", mm: "mm",
  gr: "gr", g: "g",
  fps: "ft/s", mps: "m/s",
  mph: "mph", kmh: "km/h", knots: "knots",
  F: "°F", C: "°C",
  inHg: "inHg", hPa: "hPa", psi: "psi",
};

function syncUnitLabels() {
  document.querySelectorAll("[data-unit]").forEach((el) => {
    const unit = field(el.getAttribute("data-unit"));
    el.textContent = UNIT_LABELS[unit] || unit;
  });
}

function syncClickOptions() {
  const unit = field("angularUnit") === "MIL" ? "MIL" : "MOA";
  const select = $("clickValue");
  const current = select.value;
  [...select.options].forEach((opt) => {
    const match = opt.getAttribute("data-angular") === unit;
    opt.hidden = !match;
    opt.disabled = !match;
  });
  const visible = [...select.options].filter((opt) => !opt.disabled);
  if (!visible.some((opt) => opt.value === current)) {
    select.value = visible[0]?.value || (unit === "MIL" ? "0.1" : "0.25");
  }
}

function rerenderClicks() {
  if (!state.lastResult) return;
  const form = readForm();
  state.displayRows = displayRowsFrom(state.lastResult, form);
  renderResult(state.lastResult, form);
}

function clickStep(form) {
  const chosen = Number(form.clickValue);
  if (Number.isFinite(chosen) && chosen > 0) return chosen;
  return form.angularUnit === "MIL" ? 0.1 : 0.25;
}

function formatClicks(angle, step) {
  if (!Number.isFinite(angle) || !Number.isFinite(step) || step === 0) return "";
  return String(Math.round(angle / step));
}

function applyLoadPreset(id) {
  const preset = presetById(id);
  if (!preset) return;
  const units = currentUnits();
  $("ammunitionName").value = preset.ammunitionName;
  $("caliber").value = String(Number(fromMeters(toMeters(preset.caliberIn, "in"), units.caliberUnit).toPrecision(8)));
  $("weight").value = String(Number((units.weightUnit === "g" ? preset.weightGr * 0.06479891 : preset.weightGr).toPrecision(8)));
  $("dragModel").value = preset.dragModel;
  $("bc").value = String(preset.bc);
  $("mv").value = String(Number((units.velocityUnit === "mps" ? preset.mvFps * 0.3048 : preset.mvFps).toPrecision(8)));
  $("zeroRange").value = String(Number(fromMeters(toMeters(preset.zeroYd, "yd"), units.distanceUnit).toPrecision(8)));
  $("sightHeight").value = String(Number(fromMeters(toMeters(preset.sightIn, "in"), units.sightUnit).toPrecision(8)));
}

function showValidation() {
  const form = readForm();
  const { errors, warnings } = validateForm(form);
  document.querySelectorAll("[data-warn]").forEach((el) => { el.textContent = ""; });
  for (const item of [...warnings, ...errors]) {
    const el = document.querySelector(`[data-warn="${item.field}"]`);
    if (el) el.textContent = item.message;
  }
  $("formErrors").textContent = errors.map((e) => e.message).join(" ");
  $("calculate").disabled = !canCalculate(form);
  $("icaoNote").hidden = field("atmosphereMode") !== "icao";
  syncUnitToggles();
  if (field("windDirection") !== "") $("windClock").value = clockFromDegrees(Number(field("windDirection")));
  if (!canCalculate(form) && state.lastResult) {
    clearResults();
  }
  return form;
}

function clearResults() {
  state.lastResult = null;
  state.displayRows = [];
  $("results-panel").hidden = true;
  $("export-panel").hidden = true;
}

function persist() {
  if (state.corruptStorage) return;
  const form = readForm();
  saveInputs(storage, form);
}

function toEngineInput(form) {
  const defaultsUsed = [];
  const atmosphereMode = form.atmosphereMode === "fetched-unconfirmed" ? "confirmed-fetch" : form.atmosphereMode;
  if (form.atmosphereMode === "icao") defaultsUsed.push("ICAO standard atmosphere");
  if ((parseNumber(form.zeroHeight) ?? 0) === 0) defaultsUsed.push("zero height 0");
  if ((parseNumber(form.shootingAngle) ?? 0) === 0) defaultsUsed.push("shooting angle 0");
  if ((parseNumber(form.windSpeed) ?? 0) === 0) defaultsUsed.push("wind speed 0");
  const humidityPercent = resolvedHumidityPercent(atmosphereMode, form.humidity);
  if (atmosphereMode === "manual" && (form.humidity === "" || form.humidity === "50")) defaultsUsed.push("humidity 50%");

  const input = {
    zeroRangeM: toMeters(Number(form.zeroRange), form.distanceUnit),
    sightHeightM: toMeters(Number(form.sightHeight), form.sightUnit),
    zeroHeightM: toMeters(Number(form.zeroHeight || 0), form.sightUnit),
    bulletDiameterM: toMeters(Number(form.caliber), form.caliberUnit),
    bulletMassKg: toKg(Number(form.weight), form.weightUnit),
    dragModel: form.dragModel,
    ballisticCoefficient: Number(form.bc),
    muzzleVelocityMps: toMps(Number(form.mv), form.velocityUnit),
    maxRangeM: toMeters(Number(form.maxRange), form.distanceUnit),
    stepM: toMeters(Number(form.step), form.distanceUnit),
    distanceBasis: form.distanceBasis,
    shootingAngleDeg: Number(form.shootingAngle || 0),
    angularUnit: form.angularUnit,
    windSpeedMps: toMps(Number(form.windSpeed || 0), form.windUnit),
    windDirectionDeg: Number(form.windDirection || 0),
    atmosphereMode: atmosphereMode === "confirmed-fetch" ? "confirmed-fetch" : atmosphereMode,
    rifleName: form.rifleName,
    ammunitionName: form.ammunitionName,
    defaultsUsed,
    displayUnits: {
      distanceUnit: form.distanceUnit,
      dropUnit: form.sightUnit,
      velocityUnit: form.velocityUnit,
      energyUnit: form.energyUnit,
      angularUnit: form.angularUnit,
    },
  };
  if (atmosphereMode !== "icao") {
    input.temperatureK = toKelvin(Number(form.temperature), form.tempUnit);
    input.humidityPercent = humidityPercent;
    input.pressurePa = toPascal(Number(form.pressure), form.pressureUnit);
    input.pressureType = form.pressureType;
    input.altitudeM = toMeters(Number(form.altitude || 0), form.altitudeUnit);
    if (state.weatherCache?.seaLevelPressureHpa != null && form.pressureType === "station") {
      input.seaLevelPressurePa = state.weatherCache.seaLevelPressureHpa * 100;
    }
  }
  return input;
}

function displayRowsFrom(result, form) {
  const step = clickStep(form);
  return result.rows.map((row) => ({
    range: formatRange(row.rangeM, form.distanceUnit, { step: Number(form.step), zeroRange: Number(form.zeroRange) }),
    rangeValue: fromMeters(row.rangeM, form.distanceUnit),
    drop: formatDrop(row.dropM, form.sightUnit),
    dropValue: form.sightUnit === "cm" ? row.dropM / 0.01 : row.dropM / 0.0254,
    elevation: formatAngle(row.elevation),
    elevationClicks: formatClicks(row.elevation, step),
    windHold: row.windHold == null ? "" : `${formatAngle(Math.abs(row.windHold))}${Math.abs(row.lateralM) < 1e-6 ? "" : row.lateralM < 0 ? " R" : " L"}`,
    windClicks: row.windHold == null ? "" : formatClicks(Math.abs(row.windHold), step),
    lateralM: row.lateralM,
    windValue: form.sightUnit === "cm" ? row.lateralM / 0.01 : row.lateralM / 0.0254,
    velocity: formatVelocity(row.velocityMps, form.velocityUnit),
    energy: formatEnergy(row.energyJ, form.energyUnit),
    timeS: formatTof(row.timeS),
    mach: row.mach,
    isZeroRow: row.isZeroRow,
    zeroLabel: row.isZeroRow
      ? (Math.abs(Number(form.shootingAngle || 0)) > 0.05 ? "LEVEL ZERO" : "ZERO")
      : "",
  }));
}

function rowClass(row) {
  if (row.isZeroRow) return "zero";
  if (row.mach != null && row.mach < 1) return "subsonic";
  if (row.mach != null && row.mach < 1.2) return "transonic";
  return "";
}

function renderResult(result, form) {
  const wind = Number(form.windSpeed) > 0;
  const click = clickStep(form);
  const clickLabel = form.angularUnit === "MIL" ? `${click} MIL` : `${click} MOA`;
  const rowsHtml = result.rows.map((row, i) => {
    const d = state.displayRows[i];
    const inclined = Math.abs(Number(form.shootingAngle || 0)) > 0.05;
    const zeroBadge = row.isZeroRow
      ? ` <span class="zero-label">${inclined ? "level zero" : "zero"}</span>`
      : "";
    return `<tr class="${rowClass(row)}">
      <td>${d.range}${zeroBadge}</td>
      <td>${d.drop}</td>
      <td>${d.elevation}</td>
      <td>${d.elevationClicks}</td>
      ${wind ? `<td>${d.windHold}</td><td>${d.windClicks}</td>` : ""}
      <td>${d.velocity}</td>
      <td>${d.energy}</td>
      <td>${d.timeS}</td>
    </tr>`;
  }).join("");

  const last = state.displayRows.at(-1) || {};
  const maxDrop = state.displayRows.reduce((best, row) => (row.dropValue > best.dropValue ? row : best), state.displayRows[0] || { drop: "—", dropValue: 0 });
  const maxWind = state.displayRows.reduce((best, row) => (Math.abs(row.windValue) > Math.abs(best.windValue) ? row : best), state.displayRows[0] || { windHold: "—", windValue: 0 });
  const weather = result.weather || {};
  const chart = trajectoryChartSvg(
    state.displayRows.map((row) => ({ range: row.rangeValue, drop: row.dropValue, wind: row.windValue })),
    { dropUnit: form.sightUnit, rangeUnit: form.distanceUnit },
  );

  $("resultCard").innerHTML = `
    <p class="disclaimer">${result.estimateStatement} ${result.omissionStatement}</p>
    <div class="kpi-strip">
      <div class="kpi"><span class="k">Zero</span><span class="v">${formatAngle(result.zero.zeroCorrection)} ${form.angularUnit === "MIL" ? "MIL" : "MOA"}</span></div>
      <div class="kpi"><span class="k">Air density / DA</span><span class="v">${result.atmosphere.densityKgM3.toFixed(3)} kg/m³<br>${formatDensityAltitude(result.atmosphere.densityAltitudeM, form.distanceUnit)}</span></div>
      <div class="kpi"><span class="k">Max drop</span><span class="v">${maxDrop.drop} ${escapeHtml(form.sightUnit)}</span></div>
      <div class="kpi"><span class="k">Max wind</span><span class="v">${wind ? `${maxWind.windHold || "0"}` : "none"}</span></div>
    </div>
    <div class="chart-wrap">${chart}</div>
    <p class="help">Chart drop is signed: negative is above the line of sight, positive is below.${wind ? " Bullet drift is physical displacement: + Right / − Left. A 3 o’clock wind drifts the bullet left, and the table hold is to the right." : " No wind is entered, so the chart shows drop only."}</p>
    <h3>Range table</h3>
    <p class="help">Drop is relative to the line of sight. Positive drop is below the line of sight. Come-up clicks use ${escapeHtml(clickLabel)}. Ranges are ${form.distanceBasis === "horizontal" ? "horizontal" : "line-of-sight"}.${Math.abs(Number(form.shootingAngle || 0)) > 0.05 ? " On an inclined shot the level-zero range is marked “level zero”; drop at that range is not necessarily zero." : ""}</p>
    <div class="legend">
      <span class="lg-zero">Zero row</span>
      <span class="lg-transonic">Transonic, Mach &lt; 1.2</span>
      <span class="lg-subsonic">Subsonic, Mach &lt; 1.0</span>
    </div>
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Range (${form.distanceUnit})</th>
            <th>Drop below LOS (+) (${escapeHtml(form.sightUnit)})</th>
            <th>Come-up (${escapeHtml(form.angularUnit)})</th>
            <th>Elev clicks</th>
            ${wind ? `<th>Wind hold (${escapeHtml(form.angularUnit)}, R/L)</th><th>Wind clicks</th>` : ""}
            <th>Velocity (${form.velocityUnit})</th>
            <th>Calculated energy (${form.energyUnit})</th>
            <th>Time of flight (s)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
    <details class="notes">
      <summary>Model notes and provenance</summary>
      <h3>Zero confirmation</h3>
      <p>${result.zero.confirmed
        ? `Level zero is confirmed: calculated drop relative to the level line of sight is ${formatDrop(result.zero.dropM, form.sightUnit)} ${escapeHtml(form.sightUnit)}, within the numerical tolerance, for sight height ${escapeHtml(form.sightHeight)} ${escapeHtml(form.sightUnit)}, zero range ${escapeHtml(form.zeroRange)} ${escapeHtml(form.distanceUnit)}, and the atmosphere shown.`
        : "Zero confirmation failed."}</p>
      <p>Zero correction: ${formatAngle(result.zero.zeroCorrection)} ${form.angularUnit === "MIL" ? "milliradian" : "MOA"} above a level line of sight. The zero is solved on level ground, then the bore is rotated by the shooting angle of this shot. A shooter who is already zeroed on level ground dials or holds the come-up from this zero.</p>
      <p>Air density and speed of sound follow ICAO lapse with height along the trajectory, starting from the firing-point atmosphere.</p>
      <h3>Atmosphere</h3>
      <p>${result.atmosphereLabel}. Density ${result.atmosphere.densityKgM3.toFixed(4)} kg/m³. Speed of sound ${result.atmosphere.speedOfSoundMps.toFixed(2)} m/s. Density altitude ${formatDensityAltitude(result.atmosphere.densityAltitudeM, form.distanceUnit)}.</p>
      <p>Station pressure used: ${(result.atmosphere.stationPressurePa / 100).toFixed(2)} hPa.
        ${result.atmosphere.seaLevelPressurePa != null ? ` Sea-level pressure: ${(result.atmosphere.seaLevelPressurePa / 100).toFixed(2)} hPa.` : ""}
        ${result.atmosphere.conversionApplied ? " Sea-level pressure was converted to station pressure with altitude." : " Altitude was not applied a second time."}</p>
      <p>Angular unit: ${form.angularUnit === "MIL" ? "milliradian" : "true MOA"}. Distance unit: ${escapeHtml(form.distanceUnit)}. Shooting angle ${escapeHtml(form.shootingAngle || 0)}°.</p>
      <p>${ROUNDING_STATEMENT}</p>
      <p>${result.energyStatement} ${result.headwindStatement}</p>
      <div class="meta">Engine ${result.engineVersion}
Model ${result.modelName}
Drag ${result.dragModel} / ${result.dragTableId} ${result.dragTableVersion}
${result.bcReferenceNote}
Atmosphere ${result.atmosphereModel}; mode ${result.atmosphereMode}
Integration ${result.integrationMethod}, fixed step ${result.integrationStepS} s
Timestamp ${result.timestamp}
Rifle ${escapeHtml(form.rifleName || "(none)")}
Ammunition ${escapeHtml(form.ammunitionName || "(none)")}
Zero ${escapeHtml(form.zeroRange)} ${escapeHtml(form.distanceUnit)}; sight ${escapeHtml(form.sightHeight)} ${escapeHtml(form.sightUnit)}; zero height ${escapeHtml(form.zeroHeight || 0)}
Caliber ${escapeHtml(form.caliber)} ${escapeHtml(form.caliberUnit)}; weight ${escapeHtml(form.weight)} ${escapeHtml(form.weightUnit)}; BC ${escapeHtml(form.bc)} ${escapeHtml(form.dragModel)}; MV ${escapeHtml(form.mv)} ${escapeHtml(form.velocityUnit)}
Wind ${escapeHtml(form.windSpeed || 0)} ${escapeHtml(form.windUnit)} from ${escapeHtml(form.windDirection || "n/a")}° relative to the shot
Defaults: ${escapeHtml((result.provenance.defaultsUsed || []).join(", ") || "none")}
Weather source: ${escapeHtml(weather.source || result.atmosphereMode)}${weather.source === "fetched" && weather.provider ? `; ${escapeHtml(weather.provider)}` : ""}${weather.source === "fetched" && weather.placeName ? `; ${escapeHtml(weather.placeName)}` : ""}
Last row ${escapeHtml(last.range || "")} ${escapeHtml(form.distanceUnit)}
${result.omissionStatement}
${result.estimateStatement}</div>
      <p class="help">Chronograph error, BC uncertainty, atmosphere error, and wind error move the result. This calculator omits spin drift, Coriolis, and aerodynamic jump.</p>
    </details>
  `;
  $("results-panel").hidden = false;
  $("export-panel").hidden = false;
}

function calculate() {
  const form = showValidation();
  if (!canCalculate(form)) return;
  const input = toEngineInput(form);
  let outcome;
  try {
    outcome = calculateTrajectory(input);
  } catch (err) {
    $("formErrors").textContent = `Calculation failed. ${err.message}`;
    clearResults();
    return;
  }
  if (!outcome.ok) {
    $("formErrors").textContent = outcome.error;
    $("results-panel").hidden = true;
    $("export-panel").hidden = true;
    state.lastResult = null;
    return;
  }
  const timestamp = new Date().toISOString();
  const losRad = (Number(form.shootingAngle || 0) * Math.PI) / 180;
  const zeroCorrRad = outcome.result.zero.launchAngleRad - losRad;
  const zeroCorrection = form.angularUnit === "MIL"
    ? zeroCorrRad * 1000
    : (zeroCorrRad * 180 / Math.PI) * 60;
  const fetched = form.atmosphereMode === "confirmed-fetch";
  const result = {
    ...outcome.result,
    timestamp,
    displayUnits: input.displayUnits,
    displayForm: form,
    zero: { ...outcome.result.zero, zeroCorrection },
    weather: {
      source: form.atmosphereMode === "icao" ? "standard" : fetched ? "fetched" : "manual",
      provider: fetched ? (state.weatherCache?.provider || "") : "",
      placeName: fetched ? (state.selectedPlace?.name || state.weatherCache?.placeName || "") : "",
      latitude: fetched ? (state.selectedPlace?.latitude ?? state.weatherCache?.latitude) : undefined,
      longitude: fetched ? (state.selectedPlace?.longitude ?? state.weatherCache?.longitude) : undefined,
      fetchedAtIso: fetched && state.weatherCache ? new Date(state.weatherCache.fetchedAt).toISOString() : "",
    },
  };
  state.lastResult = result;
  state.displayRows = displayRowsFrom(result, form);
  renderResult(result, form);
  persist();
}

function exportOptions() {
  return {
    omitCoordinates: $("omitCoordinates").checked,
    omitLocation: $("omitLocation").checked,
  };
}

function drawCardImage() {
  const result = state.lastResult;
  const rows = state.displayRows;
  const canvas = document.createElement("canvas");
  const width = 1200;
  const rowH = 22;
  const height = 520 + rows.length * rowH;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#111";
  ctx.font = "16px sans-serif";
  const form = result.displayForm || {};
  const lines = [
    "Trajectory calculator range card",
    result.estimateStatement,
    result.omissionStatement,
    result.energyStatement,
    `Engine ${result.engineVersion}  ${result.dragModel}  ${result.atmosphereMode}  ${result.timestamp}`,
    `Zero confirmed: ${result.zero.confirmed}  drop ${formatDrop(result.zero.dropM, form.sightUnit || "in")} ${form.sightUnit || "in"}`,
    `Drag ${result.dragModel}  atmosphere ${result.atmosphereLabel}`,
    `Inputs: zero ${form.zeroRange || ""} ${form.distanceUnit || ""}; sight ${form.sightHeight || ""} ${form.sightUnit || ""}; BC ${form.bc || ""} ${form.dragModel || ""}; MV ${form.mv || ""} ${form.velocityUnit || ""}`,
  ];
  lines.forEach((line, i) => ctx.fillText(line, 24, 32 + i * 22));
  let y = 230;
  ctx.font = "14px sans-serif";
  ctx.fillText(`Range (${form.distanceUnit || ""})    Drop (${form.sightUnit || ""})    Come-up (${form.angularUnit || ""})    Elev clicks    Wind    Wind clicks    Velocity (${form.velocityUnit || ""})    Energy (${form.energyUnit || ""})    TOF (s)`, 24, y);
  y += rowH;
  for (const row of rows) {
    const mark = row.zeroLabel ? `  ${row.zeroLabel}` : "";
    ctx.fillText(`${row.range}    ${row.drop}    ${row.elevation}    ${row.elevationClicks || "-"}    ${row.windHold || "-"}    ${row.windClicks || "-"}    ${row.velocity}    ${row.energy}    ${row.timeS}${mark}`, 24, y);
    y += rowH;
  }
  return canvas;
}

function refreshProfiles() {
  const loaded = loadProfiles(storage);
  const select = $("profileSelect");
  select.innerHTML = "";
  if (!loaded.ok) {
    state.corruptProfile = true;
    return;
  }
  for (const profile of loaded.profiles) {
    const opt = document.createElement("option");
    opt.value = profile.id;
    opt.textContent = profile.name;
    select.appendChild(opt);
  }
}

function refreshWeatherStatus() {
  const cache = state.weatherCache;
  if (!cache) {
    $("weatherStatus").textContent = "No cached weather.";
    return;
  }
  const age = weatherAgeMs(cache);
  const cached = `Last fetch ${formatAge(age)} from ${cache.provider}. Observation ${cache.observationTime || "unknown"}. Elevation ${cache.elevationM ?? "unknown"} m. Weather wind ${cache.weatherWindSpeedMps} m/s from ${cache.weatherWindFromDeg}° compass, not a confirmed shooting wind. Gust ${cache.weatherGustMps ?? "n/a"} m/s.`;
  $("weatherStatus").textContent = state.fetchError ? `${state.fetchError} ${cached}` : cached;
  $("fetchedBox").hidden = false;
  $("weatherWindNote").textContent = "Weather wind is shown for judgment. Set wind speed and direction relative to the line of fire yourself. Gust is not inserted into the hold.";
  if (isWeatherStale(cache)) {
    $("weatherStatus").textContent += " This fetch is older than 60 minutes.";
  }
}

async function onSearchPlace() {
  try {
    const places = await searchPlaces(field("placeQuery"));
    $("placeResults").innerHTML = places.map((place, i) =>
      `<button type="button" data-place="${i}">${escapeHtml(place.name)} (${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)})</button>`
    ).join("") || "No places found.";
    $("placeResults").onclick = (event) => {
      const idx = event.target.getAttribute("data-place");
      if (idx == null) return;
      selectPlace(places[Number(idx)]);
    };
  } catch (err) {
    $("weatherStatus").textContent = `Place search failed. ${err.message} Manual weather and ICAO standard remain available.`;
  }
}

function selectPlace(place) {
  state.selectedPlace = place;
  $("selectedPlace").textContent = `${place.name}: ${place.latitude}, ${place.longitude}`;
  $("latitude").value = place.latitude;
  $("longitude").value = place.longitude;
  const recent = loadPlaces(storage).filter((p) => p.name !== place.name);
  recent.unshift(place);
  savePlaces(storage, recent);
  renderRecent();
}

function renderRecent() {
  const places = loadPlaces(storage);
  $("recentPlaces").innerHTML = places.length
    ? `Recent places: ${places.map((p) => escapeHtml(p.name)).join("; ")}`
    : "";
}

async function onFetchWeather() {
  const latitude = Number(field("latitude"));
  const longitude = Number(field("longitude"));
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || field("latitude") === "" || field("longitude") === "") {
    state.fetchError = "Select a place or enter coordinates before fetching weather.";
    $("weatherStatus").textContent = state.fetchError;
    return;
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    state.fetchError = "Latitude must be between -90 and 90, and longitude between -180 and 180. Last confirmed values were kept.";
    $("weatherStatus").textContent = state.fetchError;
    return;
  }
  if (!state.selectedPlace || state.selectedPlace.latitude !== latitude || state.selectedPlace.longitude !== longitude) {
    state.selectedPlace = { name: state.selectedPlace?.name && state.selectedPlace.latitude === latitude ? state.selectedPlace.name : "Entered coordinates", latitude, longitude };
    $("selectedPlace").textContent = `${state.selectedPlace.name}: ${latitude}, ${longitude}`;
  }
  try {
    const cache = await fetchWeather(latitude, longitude);
    state.fetchError = "";
    cache.placeName = state.selectedPlace.name;
    state.weatherCache = cache;
    state.weatherConfirmed = false;
    saveWeather(storage, cache);
    $("atmosphereMode").value = "confirmed-fetch";
    $("temperature").value = field("tempUnit") === "F" ? ((cache.temperatureC * 9) / 5 + 32).toFixed(1) : cache.temperatureC;
    $("humidity").value = cache.humidityPercent;
    if (cache.stationPressureHpa != null) {
      $("pressureType").value = "station";
      $("pressure").value = field("pressureUnit") === "hPa" ? cache.stationPressureHpa : (cache.stationPressureHpa / 33.86389).toFixed(2);
    } else if (cache.seaLevelPressureHpa != null) {
      $("pressureType").value = "sea-level";
      $("pressure").value = field("pressureUnit") === "hPa" ? cache.seaLevelPressureHpa : (cache.seaLevelPressureHpa / 33.86389).toFixed(2);
    }
    $("weatherConfirm").checked = false;
    refreshWeatherStatus();
    clearResults();
    showValidation();
  } catch (err) {
    const kept = failedFetchKeepsLast(
      state.weatherConfirmed ? { atmosphereMode: field("atmosphereMode") } : { atmosphereMode: field("atmosphereMode") === "icao" ? "icao" : "manual" },
      state.weatherCache,
    );
    state.fetchError = `Weather fetch failed. Last confirmed or cached values were kept. ICAO standard was not substituted. ${err.message}`;
    $("weatherStatus").textContent = state.fetchError;
    if (kept.cache) refreshWeatherStatus();
  }
}

function switchPreset(preset) {
  const prev = currentUnits();
  applyPreset(preset);
  convertChangedUnits(prev, currentUnits(), presetOverwrites(preset));
  state.lastUnits = currentUnits();
  $("unitPreset").value = preset;
  clearResults();
  showValidation();
  persist();
}

function switchAngular(unit) {
  $("angularUnit").value = unit;
  syncClickOptions();
  clearResults();
  showValidation();
  persist();
}

function bind() {
  document.querySelectorAll("#inputs-panel input, #inputs-panel select").forEach((el) => {
    el.addEventListener("input", () => {
      if (el.id === "clickValue") {
        rerenderClicks();
        persist();
        return;
      }
      if (!isCalculationInput(el.id)) {
        persist();
        return;
      }
      if (el.id === "atmosphereMode" && el.value !== "confirmed-fetch") state.weatherConfirmed = true;
      if (["temperature", "pressure", "humidity", "altitude", "pressureType"].includes(el.id) && field("atmosphereMode") === "confirmed-fetch") {
        state.weatherConfirmed = true;
        $("weatherConfirm").checked = true;
      }
      const nextUnits = currentUnits();
      convertChangedUnits(state.lastUnits, nextUnits);
      state.lastUnits = currentUnits();
      clearResults();
      showValidation();
      persist();
    });
  });
  $("unitPreset").addEventListener("change", () => {
    switchPreset(field("unitPreset") === "metric" ? "metric" : field("unitPreset") === "us" ? "us" : "mixed");
  });
  $("presetUs").addEventListener("click", () => switchPreset("us"));
  $("presetMetric").addEventListener("click", () => switchPreset("metric"));
  $("angularMoa").addEventListener("click", () => switchAngular("MOA"));
  $("angularMil").addEventListener("click", () => switchAngular("MIL"));
  $("windClock").addEventListener("change", () => {
    const deg = degreesFromClock(field("windClock"));
    if (deg == null) return;
    $("windDirection").value = String(deg);
    clearResults();
    showValidation();
    persist();
  });
  $("loadPreset").addEventListener("change", () => {
    applyLoadPreset(field("loadPreset"));
    clearResults();
    showValidation();
    persist();
  });
  document.querySelectorAll("[data-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("step").value = btn.getAttribute("data-step");
      clearResults();
      showValidation();
    });
  });
  $("calculate").addEventListener("click", calculate);
  $("searchPlace").addEventListener("click", onSearchPlace);
  $("fetchWeather").addEventListener("click", onFetchWeather);
  $("useDeviceLocation").addEventListener("click", () => {
    if (!navigator.geolocation) {
      $("weatherStatus").textContent = "This browser does not provide device location.";
      return;
    }
    navigator.geolocation.getCurrentPosition((pos) => {
      selectPlace({
        name: "Device location",
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
    }, () => {
      $("weatherStatus").textContent = "Device location was not granted. Search a place or enter coordinates.";
    });
  });
  $("weatherConfirm").addEventListener("change", () => {
    state.weatherConfirmed = $("weatherConfirm").checked;
    if (state.weatherConfirmed) $("atmosphereMode").value = "confirmed-fetch";
    clearResults();
    showValidation();
  });
  $("staleAccept").addEventListener("change", () => {
    clearResults();
    showValidation();
  });
  $("saveProfile").addEventListener("click", () => {
    const loaded = loadProfiles(storage);
    if (!loaded.ok) {
      state.corruptProfile = true;
      showValidation();
      return;
    }
    const profile = {
      id: String(Date.now()),
      name: field("profileName") || field("rifleName") || "Untitled profile",
      rifleName: field("rifleName"),
      ammunitionName: field("ammunitionName"),
      caliber: field("caliber"),
      weight: field("weight"),
      bc: field("bc"),
      mv: field("mv"),
      dragModel: field("dragModel"),
      sightHeight: field("sightHeight"),
      zeroRange: field("zeroRange"),
      zeroHeight: field("zeroHeight"),
      units: profileUnitsFromForm(readForm()),
    };
    if (!profileIsValid(profile)) {
      $("formErrors").textContent = "Profile is incomplete. Enter caliber, weight, BC, muzzle velocity, sight height, and zero range.";
      return;
    }
    loaded.profiles.push(profile);
    saveProfiles(storage, loaded.profiles);
    refreshProfiles();
  });
  $("loadProfile").addEventListener("click", () => {
    const loaded = loadProfiles(storage);
    const profile = loaded.profiles.find((p) => p.id === field("profileSelect"));
    if (!profileIsValid(profile)) {
      state.corruptProfile = true;
      showValidation();
      return;
    }
    const converted = convertProfileToUnits(profile, profileUnitsFromForm(readForm()));
    if (!converted.ok) {
      $("formErrors").textContent = converted.error;
      return;
    }
    state.corruptProfile = false;
    applyForm(converted.profile);
    clearResults();
    showValidation();
  });
  $("deleteProfile").addEventListener("click", () => {
    const loaded = loadProfiles(storage);
    if (!loaded.ok) return;
    saveProfiles(storage, loaded.profiles.filter((p) => p.id !== field("profileSelect")));
    state.corruptProfile = false;
    refreshProfiles();
    showValidation();
  });
  $("resetInputs").addEventListener("click", () => {
    storage.removeItem("ballistics.v1.inputs");
    state.corruptStorage = false;
    window.location.reload();
  });
  $("clearData").addEventListener("click", () => {
    clearLocalData(storage);
    window.location.reload();
  });
  $("exportCsv").addEventListener("click", () => {
    if (!state.lastResult) return;
    downloadBlob("range-card.csv", new Blob([buildCsv(state.lastResult, state.displayRows, exportOptions())], { type: "text/csv" }));
    $("exportStatus").textContent = "CSV export created on this device.";
  });
  $("exportPdf").addEventListener("click", () => {
    if (!state.lastResult) return;
    downloadBlob("range-card.pdf", new Blob([buildPdf(state.lastResult, state.displayRows, exportOptions())], { type: "application/pdf" }));
    $("exportStatus").textContent = "PDF export created on this device.";
  });
  $("exportXlsx").addEventListener("click", () => {
    if (!state.lastResult) return;
    downloadBlob("range-card.xlsx", new Blob([buildXlsx(state.lastResult, state.displayRows, exportOptions())], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    $("exportStatus").textContent = "Excel export created on this device.";
  });
  $("exportImage").addEventListener("click", () => {
    if (!state.lastResult) return;
    drawCardImage().toBlob((blob) => downloadBlob("range-card.png", blob));
    $("exportStatus").textContent = "Image export created on this device.";
  });
  $("printCard").addEventListener("click", () => window.print());
}

function init() {
  const stored = loadInputs(storage);
  if (!stored.ok) {
    state.corruptStorage = true;
  } else if (stored.value) {
    applyForm(stored.value);
  }
  const weather = loadWeather(storage);
  if (weather.ok) state.weatherCache = weather.value;
  refreshProfiles();
  renderRecent();
  refreshWeatherStatus();
  bind();
  state.lastUnits = currentUnits();
  if (!field("clickValue")) $("clickValue").value = field("angularUnit") === "MIL" ? "0.1" : "0.25";
  showValidation();
}

init();
