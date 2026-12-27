import { calculateTrajectory, trueLoad } from "../engine/index.js";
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
  radiansToMil,
  radiansToMoa,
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
import { convertLinearDrop, convertTwistRate, isCalculationInput, presetOverwrites, resolvedHumidityPercent } from "./form-units.js";
import { convertProfileToUnits, profileUnitsFromForm } from "./profiles.js";
import { clockFromDegrees, degreesFromClock, presetById } from "./presets.js";
import { trajectoryChartSvg } from "./chart.js";
import { targetImpactSvg, targetPresetLabel } from "./target-impact.js";
import {
  rasterizeSvgToPng,
  standaloneTargetSvg,
  targetImpactFilename,
  targetPrintCardHtml,
} from "./target-card.js";
import { formatTruingProvenance, truingRecordFromSolution, truingSolverSummary } from "./truing-note.js";
import { alignComparisonRows, chartSeriesFromDisplay, snapshotLoad } from "./compare.js";
import { buildPocketDopeSvg } from "./pocket.js";
import { registerServiceWorker } from "./pwa.js";
import { bindTableScrollCues, TABLE_SCROLL_HINT } from "./table-scroll.js";
import { applyHelpView, isHelpHash } from "./help-view.js";
import {
  clearSessionMemory,
  loadPlaces,
  loadProfiles,
  profileIsValid,
  purgeLegacyLocalStorage,
  savePlaces,
  saveProfiles,
} from "./storage.js";
import { applyAllowedForm } from "./form-apply.js";
import {
  buildSessionExport,
  parseSessionImport,
  sessionDownloadFilename,
  sessionImportErrorMessage,
} from "./session-file.js";
import {
  cachedWeatherSummary,
  failedFetchKeepsLast,
  formatCoordinate,
  formatCoordinates,
  placeSearchResultLabel,
  fetchWeather,
  isWeatherStale,
  localWeatherFillOutcome,
  outOfRangeCoordinateMessage,
  selectedPlaceFromCoordinates,
  selectedPlaceLabel,
  weatherFailureKeepDetail,
  weatherProvenanceForResult,
  weatherFetchFailureMessage,
  searchPlaces,
  weatherFillFailureMessage,
} from "./weather.js";
import { buildCsv, buildPdf, buildXlsx, downloadBlob, locationForExport } from "./export.js";

const $ = (id) => document.getElementById(id);
let stopTableScrollCues = () => {};

function refreshTableScrollCues() {
  stopTableScrollCues();
  stopTableScrollCues = bindTableScrollCues(document);
}
const LOCAL_WEATHER_IDLE = "Optional. Uses device location only when you click. Fields stay editable after a fill.";
let defaultFormSnapshot = null;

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
  weatherFetchSource: "",
  exportStatus: "",
  lastEngineInput: null,
  truingSolution: null,
  truingProvenance: null,
  lastTwistUnit: null,
  loadA: null,
  loadB: null,
  comparisonRows: [],
  localWeatherFilledAt: "",
  vizTab: "trajectory",
  targetPreset: "idpa",
  groupMoa: 0,
  includeWindDrift: false,
  targetCardStatus: "",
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
    bcReference: field("bcReference") || "icao",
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
    spinDriftEnabled: $("spinDriftEnabled").checked,
    twistRate: field("twistRate"),
    twistUnit: field("twistUnit"),
    twistDirection: field("twistDirection"),
    bulletLength: field("bulletLength"),
    coriolisEnabled: $("coriolisEnabled").checked,
    shooterLatitude: field("shooterLatitude"),
    shootingAzimuth: field("shootingAzimuth"),
  };
}

function applyForm(form) {
  applyAllowedForm(form, $);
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
    twistUnit: field("twistUnit"),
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
    convertNumber("truingRange", conv);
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
    convertNumber("bulletLength", (v) => fromMeters(toMeters(v, prev.caliberUnit), next.caliberUnit));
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
  if (prev.sightUnit !== next.sightUnit && field("truingDropUnit") !== "angular") {
    convertNumber("truingDrop", (v) => convertLinearDrop(v, prev.sightUnit, next.sightUnit));
  }
  if (prev.twistUnit && next.twistUnit && prev.twistUnit !== next.twistUnit) {
    convertNumber("twistRate", (v) => convertTwistRate(v, prev.twistUnit, next.twistUnit));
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
  const elrErrors = [];
  if (form.spinDriftEnabled) {
    const twist = Number(form.twistRate);
    if (!Number.isFinite(twist) || twist <= 0) elrErrors.push("Barrel twist rate must be greater than zero.");
  }
  if (form.coriolisEnabled) {
    const lat = Number(form.shooterLatitude);
    const az = Number(form.shootingAzimuth);
    if (form.shooterLatitude === "" || !Number.isFinite(lat) || lat < -90 || lat > 90) {
      elrErrors.push("Coriolis latitude must be between -90 and 90 degrees.");
    }
    if (form.shootingAzimuth === "" || !Number.isFinite(az) || az < 0 || az > 360) {
      elrErrors.push("Shooting azimuth must be between 0 and 360 degrees.");
    }
  }
  const elrWarn = document.querySelector('[data-warn="elr"]');
  if (elrWarn) elrWarn.textContent = elrErrors.join(" ");
  $("formErrors").textContent = [...errors.map((e) => e.message), ...elrErrors].join(" ");
  $("calculate").disabled = !canCalculate(form) || elrErrors.length > 0;
  syncTruingDropUnitLabel();
  $("icaoNote").hidden = field("atmosphereMode") !== "icao";
  $("manualHumidityNote").hidden = field("atmosphereMode") !== "manual";
  syncUnitToggles();
  if (field("windDirection") !== "") $("windClock").value = clockFromDegrees(Number(field("windDirection")));
  if ((!canCalculate(form) || elrErrors.length > 0) && state.lastResult) {
    clearResults();
  }
  return form;
}

function clearResults() {
  state.lastResult = null;
  state.displayRows = [];
  $("results-panel").hidden = true;
  $("export-panel").hidden = true;
  $("compareCard").hidden = true;
  $("compareCard").innerHTML = "";
  $("pocketPreview").hidden = true;
  $("pocketPreview").innerHTML = "";
  if ($("targetCardPrint")) {
    $("targetCardPrint").hidden = true;
    $("targetCardPrint").innerHTML = "";
  }
  if ($("exportStatus")) $("exportStatus").textContent = "";
  clearPrintModes();
  refreshTableScrollCues();
}

function persist() {
  // Session state stays in memory. Closing or reloading the tab discards it.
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
    bcReference: form.bcReference === "asm" ? "asm" : "icao",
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
    spinDriftEnabled: Boolean(form.spinDriftEnabled),
    twistDirection: form.twistDirection || "right",
    coriolisEnabled: Boolean(form.coriolisEnabled),
  };
  if (form.spinDriftEnabled) {
    const twist = Number(form.twistRate);
    input.twistInPerTurn = form.twistUnit === "mm" ? twist / 25.4 : twist;
    if (form.bulletLength !== "" && Number.isFinite(Number(form.bulletLength))) {
      input.bulletLengthM = toMeters(Number(form.bulletLength), form.caliberUnit);
    }
  }
  if (form.coriolisEnabled) {
    input.latitudeDeg = Number(form.shooterLatitude);
    input.azimuthDeg = Number(form.shootingAzimuth);
  }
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

function impactRowsFromDisplay(rows) {
  return (rows || []).map((row) => ({
    range: row.rangeValue,
    drop: row.dropValue,
    wind: row.windValue,
  }));
}

function visualizationMarkup(form, chart) {
  const targetActive = state.vizTab === "target";
  const windIsZero = !(Number(form.windSpeed) > 0);
  const targetSvg = targetImpactSvg(impactRowsFromDisplay(
    state.loadA && state.loadB ? state.loadA.displayRows : state.displayRows,
  ), {
    targetId: state.targetPreset,
    groupMoa: state.groupMoa,
    includeWind: state.includeWindDrift,
    windIsZero,
    distanceUnit: form.distanceUnit,
    dropUnit: form.sightUnit,
    zeroRange: Number(form.zeroRange),
    maxRange: Number(form.maxRange),
    sightHeight: Number(form.sightHeight),
  });
  const presetIdpa = state.targetPreset !== "uspsa";
  const moa = Number(state.groupMoa) || 0;
  const comparing = Boolean(state.loadA && state.loadB);
  return `
    <div class="chart-panel">
      <div class="seg chart-tabs" role="tablist" aria-label="Results visualization">
        <button type="button" class="seg-btn${targetActive ? "" : " is-active"}" role="tab" id="tabTrajectory" data-viz-tab="trajectory" aria-selected="${targetActive ? "false" : "true"}" aria-controls="chartView" tabindex="${targetActive ? "-1" : "0"}">Trajectory curve</button>
        <button type="button" class="seg-btn${targetActive ? " is-active" : ""}" role="tab" id="tabTarget" data-viz-tab="target" aria-selected="${targetActive ? "true" : "false"}" aria-controls="targetView" tabindex="${targetActive ? "0" : "-1"}">Target impact</button>
      </div>
      <div id="chartView" class="chart-wrap" role="tabpanel" aria-labelledby="tabTrajectory"${targetActive ? " hidden" : ""}>${chart}</div>
      <div id="targetView" class="target-view" role="tabpanel" aria-labelledby="tabTarget"${targetActive ? "" : " hidden"}>
        <div class="target-controls">
          <div class="target-control">
            <span class="unit-label" id="targetPresetLabel">Target preset</span>
            <div class="seg" role="radiogroup" aria-labelledby="targetPresetLabel">
              <button type="button" class="seg-btn${presetIdpa ? " is-active" : ""}" role="radio" data-target-preset="idpa" aria-checked="${presetIdpa ? "true" : "false"}">${escapeHtml(targetPresetLabel("idpa", form.distanceUnit))}</button>
              <button type="button" class="seg-btn${presetIdpa ? "" : " is-active"}" role="radio" data-target-preset="uspsa" aria-checked="${presetIdpa ? "false" : "true"}">${escapeHtml(targetPresetLabel("uspsa", form.distanceUnit))}</button>
            </div>
          </div>
          <div class="target-control">
            <span class="unit-label" id="groupMoaLabel">Group size (MOA rings)</span>
            <div class="seg" role="radiogroup" aria-labelledby="groupMoaLabel">
              <button type="button" class="seg-btn${moa === 0 ? " is-active" : ""}" role="radio" data-group-moa="0" aria-checked="${moa === 0 ? "true" : "false"}">Off</button>
              <button type="button" class="seg-btn${moa === 1 ? " is-active" : ""}" role="radio" data-group-moa="1" aria-checked="${moa === 1 ? "true" : "false"}">1 MOA</button>
              <button type="button" class="seg-btn${moa === 2 ? " is-active" : ""}" role="radio" data-group-moa="2" aria-checked="${moa === 2 ? "true" : "false"}">2 MOA</button>
              <button type="button" class="seg-btn${moa === 3 ? " is-active" : ""}" role="radio" data-group-moa="3" aria-checked="${moa === 3 ? "true" : "false"}">3 MOA</button>
            </div>
          </div>
          <div class="target-control">
            <span class="unit-label" id="windDriftLabel">Wind drift</span>
            <div class="seg" role="radiogroup" aria-labelledby="windDriftLabel">
              <button type="button" class="seg-btn${state.includeWindDrift ? "" : " is-active"}" role="radio" data-wind-drift="centerline" aria-checked="${state.includeWindDrift ? "false" : "true"}">Centerline (vertical only)</button>
              <button type="button" class="seg-btn${state.includeWindDrift ? " is-active" : ""}" role="radio" data-wind-drift="include" aria-checked="${state.includeWindDrift ? "true" : "false"}">Include wind drift</button>
            </div>
          </div>
        </div>
        <p class="help" id="targetWindNote">${windIsZero ? "Wind is 0, so impacts stay on the centerline." : (state.includeWindDrift ? "Impacts include calculated wind drift." : "Centerline view uses vertical drop only. Switch to Include wind drift to shift impacts by the calculated drift.")}</p>
        ${comparing ? `<p class="help" id="targetCompareNote">Target impact plots Load A only.</p>` : ""}
        <div class="chart-wrap target-wrap">${targetSvg}</div>
        <p class="help">Point of aim is the vital-zone center. Impacts use the calculated drop${state.includeWindDrift ? " and wind drift" : ""}. Distances follow the selected US or Metric units. Group rings scale with range. The muzzle starts about one sight-height below the line of sight and is omitted from the plotted marks.</p>
        <div class="target-actions">
          <button type="button" data-print-target-card>Print target card</button>
          <button type="button" data-download-target-svg>Download target SVG</button>
          <button type="button" data-download-target-png>Download target PNG</button>
        </div>
        <p class="help target-card-status" id="targetCardStatus"></p>
      </div>
    </div>
  `;
}

function comparisonChartRows() {
  if (!state.loadA || !state.loadB) return {};
  return {
    compareRows: chartSeriesFromDisplay(state.loadB.displayRows),
    primaryLabel: "Load A",
    compareLabel: "Load B",
  };
}

function renderComparison() {
  if (!state.loadA || !state.loadB) {
    $("compareCard").hidden = true;
    $("compareCard").innerHTML = "";
    refreshTableScrollCues();
    return;
  }
  const form = state.loadB.form || readForm();
  const rows = alignComparisonRows(state.loadA.result, state.loadB.result);
  state.comparisonRows = rows;
  const body = rows.map((row) => {
    const range = formatRange(row.rangeM, form.distanceUnit, { step: Number(form.step), zeroRange: Number(form.zeroRange) });
    const dropA = formatDrop(row.dropA, form.sightUnit);
    const dropB = formatDrop(row.dropB, form.sightUnit);
    const dropANum = Number(dropA);
    const dropBNum = Number(dropB);
    const dDrop = (dropBNum - dropANum).toFixed(1);
    const windA = form.sightUnit === "cm" ? (row.lateralA / 0.01).toFixed(1) : (row.lateralA / 0.0254).toFixed(1);
    const windB = form.sightUnit === "cm" ? (row.lateralB / 0.01).toFixed(1) : (row.lateralB / 0.0254).toFixed(1);
    const dDrift = (Number(windB) - Number(windA)).toFixed(1);
    const velA = formatVelocity(row.velocityA, form.velocityUnit);
    const velB = formatVelocity(row.velocityB, form.velocityUnit);
    const enA = formatEnergy(row.energyA, form.energyUnit);
    const enB = formatEnergy(row.energyB, form.energyUnit);
    return `<tr>
      <td>${range}</td>
      <td>${dropA}</td><td>${dropB}</td><td>${dDrop}</td>
      <td>${windA}</td><td>${windB}</td><td>${dDrift}</td>
      <td>${velA}</td><td>${velB}</td>
      <td>${enA}</td><td>${enB}</td>
    </tr>`;
  }).join("");
  $("compareCard").hidden = false;
  $("compareCard").innerHTML = `
    <h3>Load comparison</h3>
    <p class="help">Load A is the pinned baseline. Load B is the overlay. Drop delta is Load B minus Load A. Drift uses + Right / − Left.</p>
    <div class="table-frame">
      <p class="table-scroll-hint" id="compareTableScrollHint" hidden>${TABLE_SCROLL_HINT}</p>
      <div class="table-scroll-shell">
        <div class="table-scroll" tabindex="0" role="region" aria-label="Load comparison table" aria-describedby="compareTableScrollHint">
          <table class="compare-table">
            <thead>
              <tr>
                <th>Range (${escapeHtml(form.distanceUnit)})</th>
                <th>Drop A (${escapeHtml(form.sightUnit)})</th><th>Drop B (${escapeHtml(form.sightUnit)})</th><th>Δ drop (${escapeHtml(form.sightUnit)})</th>
                <th>Drift A (${escapeHtml(form.sightUnit)})</th><th>Drift B (${escapeHtml(form.sightUnit)})</th><th>Δ drift (${escapeHtml(form.sightUnit)})</th>
                <th>Vel A (${escapeHtml(form.velocityUnit)})</th><th>Vel B (${escapeHtml(form.velocityUnit)})</th>
                <th>Energy A (${escapeHtml(form.energyUnit)})</th><th>Energy B (${escapeHtml(form.energyUnit)})</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;
  refreshTableScrollCues();
}

function lateralHoldUi(result, form) {
  const hasWind = Number(form.windSpeed) > 0;
  const hasElr = Boolean(result.spinDrift) || Boolean(result.coriolis);
  if (!hasWind && !hasElr) return { show: false, kpi: "Max wind", column: "Wind hold", clicks: "Wind clicks", note: "" };
  if (hasWind && hasElr) {
    return {
      show: true,
      kpi: "Max lateral",
      column: `Lateral hold (${form.angularUnit}, R/L)`,
      clicks: "Lateral clicks",
      note: " Bullet drift is physical displacement: + Right / − Left. Lateral hold combines wind and any enabled spin-drift or Coriolis correction.",
    };
  }
  if (hasElr) {
    const spinOnly = Boolean(result.spinDrift) && !result.coriolis;
    return {
      show: true,
      kpi: spinOnly ? "Max spin drift" : "Max lateral",
      column: spinOnly ? `Spin drift hold (${form.angularUnit}, R/L)` : `Lateral hold (${form.angularUnit}, R/L)`,
      clicks: spinOnly ? "Spin drift clicks" : "Lateral clicks",
      note: spinOnly
        ? " Spin drift is physical displacement: + Right / − Left. Right-hand twist drifts right, so the hold is to the left. This is not a wind hold."
        : " Lateral drift is physical displacement: + Right / − Left. This hold includes enabled ELR corrections and is not a wind hold.",
    };
  }
  return {
    show: true,
    kpi: "Max wind",
    column: `Wind hold (${form.angularUnit}, R/L)`,
    clicks: "Wind clicks",
    note: " Bullet drift is physical displacement: + Right / − Left. A 3 o’clock wind drifts the bullet left, and the table hold is to the right.",
  };
}

function renderResult(result, form) {
  const lateral = lateralHoldUi(result, form);
  const wind = lateral.show;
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
  const chartRows = state.loadA && state.loadB
    ? chartSeriesFromDisplay(state.loadA.displayRows)
    : state.displayRows.map((row) => ({ range: row.rangeValue, drop: row.dropValue, wind: row.windValue }));
  const chart = trajectoryChartSvg(chartRows, {
    dropUnit: form.sightUnit,
    rangeUnit: form.distanceUnit,
    ...comparisonChartRows(),
  });

  $("resultCard").innerHTML = `
    <p class="disclaimer">${escapeHtml(result.estimateStatement)} ${escapeHtml(result.omissionStatement)}</p>
    <div class="kpi-strip">
      <div class="kpi"><span class="k">Zero</span><span class="v">${formatAngle(result.zero.zeroCorrection)} ${form.angularUnit === "MIL" ? "MIL" : "MOA"}</span></div>
      <div class="kpi"><span class="k">Air density / DA</span><span class="v">${result.atmosphere.densityKgM3.toFixed(3)} kg/m³<br>${formatDensityAltitude(result.atmosphere.densityAltitudeM, form.distanceUnit)}</span></div>
      <div class="kpi"><span class="k">Max drop</span><span class="v">${maxDrop.drop} ${escapeHtml(form.sightUnit)}</span></div>
      <div class="kpi"><span class="k">${escapeHtml(lateral.kpi)}</span><span class="v">${wind ? `${maxWind.windHold || "0"}` : "none"}</span></div>
      ${result.truingProvenance ? `<div class="kpi"><span class="k">Truing</span><span class="v">${escapeHtml(result.truingProvenance)}</span></div>` : ""}
    </div>
    ${visualizationMarkup(form, chart)}
    <p class="help" id="chartHelp"${state.vizTab === "target" ? " hidden" : ""}>Chart drop is signed: negative is above the line of sight, positive is below.${escapeHtml(lateral.note || " No wind is entered, so the chart shows drop only.")}</p>
    <h3>Range table</h3>
    <p class="help">Drop is relative to the line of sight. Positive drop is below the line of sight. Come-up clicks use ${escapeHtml(clickLabel)}. Ranges are ${form.distanceBasis === "horizontal" ? "horizontal" : "line-of-sight"}.${Math.abs(Number(form.shootingAngle || 0)) > 0.05 ? " On an inclined shot the level-zero range is marked “level zero”; drop at that range is not necessarily zero." : ""}</p>
    <div class="legend">
      <span class="lg-zero">Zero row</span>
      <span class="lg-transonic">Transonic, Mach &lt; 1.2</span>
      <span class="lg-subsonic">Subsonic, Mach &lt; 1.0</span>
    </div>
    <div class="table-frame">
      <p class="table-scroll-hint" id="rangeTableScrollHint" hidden>${TABLE_SCROLL_HINT}</p>
      <div class="table-scroll-shell">
        <div class="table-scroll" tabindex="0" role="region" aria-label="Range table" aria-describedby="rangeTableScrollHint">
          <table>
            <thead>
              <tr>
                <th>Range (${escapeHtml(form.distanceUnit)})</th>
                <th>Drop below LOS (+) (${escapeHtml(form.sightUnit)})</th>
                <th>Come-up (${escapeHtml(form.angularUnit)})</th>
                <th>Elev clicks</th>
                ${wind ? `<th>${escapeHtml(lateral.column)}</th><th>${escapeHtml(lateral.clicks)}</th>` : ""}
                <th>Velocity (${escapeHtml(form.velocityUnit)})</th>
                <th>Calculated energy (${escapeHtml(form.energyUnit)})</th>
                <th>Time of flight (s)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    </div>
    <details class="notes">
      <summary>Model notes and provenance</summary>
      <h3>Zero confirmation</h3>
      <p>${result.zero.confirmed
        ? `Level zero is confirmed: calculated drop relative to the level line of sight is ${formatDrop(result.zero.dropM, form.sightUnit)} ${escapeHtml(form.sightUnit)}, within the numerical tolerance, for sight height ${escapeHtml(form.sightHeight)} ${escapeHtml(form.sightUnit)}, zero range ${escapeHtml(form.zeroRange)} ${escapeHtml(form.distanceUnit)}, and the atmosphere shown.`
        : "Zero confirmation failed."}</p>
      <p>Zero correction: ${escapeHtml(formatAngle(result.zero.zeroCorrection))} ${form.angularUnit === "MIL" ? "milliradian" : "MOA"} above a level line of sight. The zero is solved on level ground, then the bore is rotated by the shooting angle of this shot. A shooter who is already zeroed on level ground dials or holds the come-up from this zero.</p>
      <p>Air density and speed of sound follow ICAO lapse with height along the trajectory, starting from the firing-point atmosphere.</p>
      <h3>Optional ELR physics</h3>
      <p>${escapeHtml(result.omissionStatement)}</p>
      <p>Spin drift, when enabled, uses Miller gyroscopic stability Sg = 30 m / (t² d³ l (1 + l²)) with a (V/2800 fps)^(1/3) correction and the atmosphere factor ((T°F + 460) / 519) × (29.92 / station inHg), then the Litz approximation drift_in = 1.25 (Sg + 1.2) TOF^1.83. Right-hand twist drifts right. The drift is added to lateral displacement and to the windage hold.</p>
      <p>Coriolis, when enabled, integrates a = −2 Ω × v with Ω = 7.2921159×10⁻⁵ rad/s. Horizontal deflection is + Right / − Left. The vertical Eötvös term makes an eastbound shot slightly high and a westbound shot slightly low. Both models stay off unless Advanced physics (ELR) is turned on.</p>
      ${result.spinDrift ? `<p>Spin drift inputs: twist 1:${escapeHtml(String(result.spinDrift.twistInPerTurn))} in, ${escapeHtml(result.spinDrift.twistDirection)}-hand, Sg ${result.spinDrift.sg.toFixed(2)}${result.spinDrift.lengthEstimated ? ", bullet length estimated from caliber and weight" : ""}.</p>` : ""}
      ${result.coriolis ? `<p>Coriolis inputs: latitude ${escapeHtml(String(result.coriolis.latitudeDeg))}°, azimuth ${escapeHtml(String(result.coriolis.azimuthDeg))}°.</p>` : ""}
      ${result.truingProvenance ? `<h3>Truing</h3><p>${escapeHtml(result.truingProvenance)}</p>` : ""}
      <h3>Atmosphere</h3>
      <p>${escapeHtml(result.atmosphereLabel)}. Density ${result.atmosphere.densityKgM3.toFixed(4)} kg/m³. Speed of sound ${result.atmosphere.speedOfSoundMps.toFixed(2)} m/s. Density altitude ${escapeHtml(formatDensityAltitude(result.atmosphere.densityAltitudeM, form.distanceUnit))}.</p>
      <p>Station pressure used: ${(result.atmosphere.stationPressurePa / 100).toFixed(2)} hPa.
        ${result.atmosphere.seaLevelPressurePa != null ? ` Sea-level pressure: ${(result.atmosphere.seaLevelPressurePa / 100).toFixed(2)} hPa.` : ""}
        ${result.atmosphere.conversionApplied ? " Sea-level pressure was converted to station pressure with altitude." : " Altitude was not applied a second time."}</p>
      <p>Angular unit: ${form.angularUnit === "MIL" ? "milliradian" : "true MOA"}. Distance unit: ${escapeHtml(form.distanceUnit)}. Shooting angle ${escapeHtml(form.shootingAngle || 0)}°.</p>
      <p>${escapeHtml(ROUNDING_STATEMENT)}</p>
      <p>${escapeHtml(result.energyStatement)} ${escapeHtml(result.headwindStatement)}</p>
      <div class="meta">Engine ${escapeHtml(result.engineVersion)}
Model ${escapeHtml(result.modelName)}
Drag ${escapeHtml(result.dragModel)} / ${escapeHtml(result.dragTableId)} ${escapeHtml(result.dragTableVersion)}
${escapeHtml(result.bcReferenceNote)}
Atmosphere ${escapeHtml(result.atmosphereModel)}; mode ${escapeHtml(result.atmosphereMode)}
Integration ${escapeHtml(result.integrationMethod)}, fixed step ${escapeHtml(String(result.integrationStepS))} s
Timestamp ${escapeHtml(result.timestamp)}
Rifle ${escapeHtml(form.rifleName || "(none)")}
Ammunition ${escapeHtml(form.ammunitionName || "(none)")}
Zero ${escapeHtml(form.zeroRange)} ${escapeHtml(form.distanceUnit)}; sight ${escapeHtml(form.sightHeight)} ${escapeHtml(form.sightUnit)}; zero height ${escapeHtml(form.zeroHeight || 0)}
Caliber ${escapeHtml(form.caliber)} ${escapeHtml(form.caliberUnit)}; weight ${escapeHtml(form.weight)} ${escapeHtml(form.weightUnit)}; BC ${escapeHtml(form.bc)} ${escapeHtml(form.dragModel)}; BC reference ${escapeHtml(form.bcReference === "asm" ? "ASM / Metro" : "ICAO")}; MV ${escapeHtml(form.mv)} ${escapeHtml(form.velocityUnit)}
${result.truingProvenance ? escapeHtml(result.truingProvenance) : ""}
Wind ${escapeHtml(form.windSpeed || 0)} ${escapeHtml(form.windUnit)} from ${escapeHtml(form.windDirection || "n/a")}° relative to the shot
Defaults: ${escapeHtml((result.provenance.defaultsUsed || []).join(", ") || "none")}
Weather source: ${escapeHtml(weather.source || result.atmosphereMode)}${weather.source === "fetched" && weather.provider ? `; ${escapeHtml(weather.provider)}` : ""}${weather.source === "fetched" && weather.placeName ? `; ${escapeHtml(weather.placeName)}` : ""}${weather.source === "fetched" && formatCoordinates(weather.latitude, weather.longitude) ? `; ${escapeHtml(formatCoordinates(weather.latitude, weather.longitude))}` : ""}
Last row ${escapeHtml(last.range || "")} ${escapeHtml(form.distanceUnit)}
${escapeHtml(result.omissionStatement)}
${escapeHtml(result.estimateStatement)}</div>
      <p class="help">Chronograph error, BC uncertainty, atmosphere error, and wind error move the result. Aerodynamic jump is omitted. Spin drift and Coriolis are omitted unless Advanced physics (ELR) is enabled.</p>
    </details>
  `;
  $("results-panel").hidden = false;
  $("export-panel").hidden = false;
  if ($("targetCardStatus") && state.targetCardStatus) {
    $("targetCardStatus").textContent = state.targetCardStatus;
  }
  renderComparison();
  refreshTableScrollCues();
}

function selectedTabSelector() {
  return state.vizTab === "target" ? "#tabTarget" : "#tabTrajectory";
}

function radioSelector(radio) {
  if (!radio) return null;
  if (radio.hasAttribute("data-target-preset")) {
    return `[data-target-preset="${radio.getAttribute("data-target-preset")}"]`;
  }
  if (radio.hasAttribute("data-group-moa")) {
    return `[data-group-moa="${radio.getAttribute("data-group-moa")}"]`;
  }
  if (radio.hasAttribute("data-wind-drift")) {
    return `[data-wind-drift="${radio.getAttribute("data-wind-drift")}"]`;
  }
  return null;
}

function rerenderVisualization(focusSelector) {
  if (!state.lastResult) return;
  const active = document.activeElement;
  const focusKey = !focusSelector && active && $("resultCard").contains(active)
    ? {
      tab: active.getAttribute("data-viz-tab"),
      preset: active.getAttribute("data-target-preset"),
      moa: active.getAttribute("data-group-moa"),
      wind: active.getAttribute("data-wind-drift"),
      printCard: active.hasAttribute("data-print-target-card"),
      downloadSvg: active.hasAttribute("data-download-target-svg"),
      downloadPng: active.hasAttribute("data-download-target-png"),
    }
    : null;
  renderResult(state.lastResult, state.lastResult.displayForm || readForm());
  const selector = focusSelector
    || (focusKey?.tab
      ? selectedTabSelector()
      : focusKey?.preset
        ? `[data-target-preset="${focusKey.preset}"]`
        : focusKey?.moa != null
          ? `[data-group-moa="${focusKey.moa}"]`
          : focusKey?.wind
            ? `[data-wind-drift="${focusKey.wind}"]`
            : focusKey?.printCard
              ? "[data-print-target-card]"
              : focusKey?.downloadSvg
                ? "[data-download-target-svg]"
                : focusKey?.downloadPng
                  ? "[data-download-target-png]"
                  : null);
  const next = selector ? $("resultCard").querySelector(selector) : null;
  if (next) next.focus();
}

function onResultCardClick(event) {
  const tab = event.target.closest("[data-viz-tab]");
  if (tab) {
    state.vizTab = tab.getAttribute("data-viz-tab") === "target" ? "target" : "trajectory";
    rerenderVisualization(selectedTabSelector());
    return;
  }
  const preset = event.target.closest("[data-target-preset]");
  if (preset) {
    state.targetPreset = preset.getAttribute("data-target-preset") === "uspsa" ? "uspsa" : "idpa";
    rerenderVisualization(radioSelector(preset));
    return;
  }
  const moa = event.target.closest("[data-group-moa]");
  if (moa) {
    const value = Number(moa.getAttribute("data-group-moa"));
    state.groupMoa = value === 1 || value === 2 || value === 3 ? value : 0;
    rerenderVisualization(radioSelector(moa));
    return;
  }
  const wind = event.target.closest("[data-wind-drift]");
  if (wind) {
    state.includeWindDrift = wind.getAttribute("data-wind-drift") === "include";
    rerenderVisualization(radioSelector(wind));
    return;
  }
  if (event.target.closest("[data-print-target-card]")) {
    printTargetCard();
    return;
  }
  if (event.target.closest("[data-download-target-svg]")) {
    downloadTargetSvg();
    return;
  }
  if (event.target.closest("[data-download-target-png]")) {
    downloadTargetPng();
  }
}

function setActiveImpactMark(marks, index) {
  marks.forEach((mark, i) => mark.setAttribute("tabindex", i === index ? "0" : "-1"));
  marks[index]?.focus();
}

function onResultCardKeydown(event) {
  const mark = event.target.closest(".impact-mark");
  if (mark && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    const marks = [...$("resultCard").querySelectorAll(".impact-mark")];
    const index = marks.indexOf(mark);
    if (index < 0 || marks.length === 0) return;
    event.preventDefault();
    let nextIndex = index;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = marks.length - 1;
    else if (event.key === "ArrowDown") nextIndex = Math.min(marks.length - 1, index + 1);
    else nextIndex = Math.max(0, index - 1);
    setActiveImpactMark(marks, nextIndex);
    return;
  }
  const tab = event.target.closest("[role='tab']");
  if (tab && (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End")) {
    event.preventDefault();
    if (event.key === "Home") state.vizTab = "trajectory";
    else if (event.key === "End") state.vizTab = "target";
    else state.vizTab = state.vizTab === "trajectory" ? "target" : "trajectory";
    rerenderVisualization(selectedTabSelector());
    return;
  }
  const radio = event.target.closest("[role='radio']");
  if (!radio || !["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const group = radio.closest("[role='radiogroup']");
  if (!group) return;
  const radios = [...group.querySelectorAll("[role='radio']")];
  const index = radios.indexOf(radio);
  if (index < 0) return;
  event.preventDefault();
  let next = radio;
  if (event.key === "Home") next = radios[0];
  else if (event.key === "End") next = radios[radios.length - 1];
  else {
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    next = radios[(index + delta + radios.length) % radios.length];
  }
  next.click();
  const selector = radioSelector(next);
  const focused = selector ? $("resultCard").querySelector(selector) : null;
  if (focused) focused.focus();
}

function calculate() {
  const form = showValidation();
  if (!canCalculate(form) || $("calculate").disabled) return;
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
    ? radiansToMil(zeroCorrRad)
    : radiansToMoa(zeroCorrRad);
  const result = {
    ...outcome.result,
    timestamp,
    displayUnits: input.displayUnits,
    displayForm: form,
    zero: { ...outcome.result.zero, zeroCorrection },
    weather: weatherProvenanceForResult({
      atmosphereMode: form.atmosphereMode,
      weatherCache: state.weatherCache,
    }),
    truingProvenance: state.truingProvenance ? formatTruingProvenance(state.truingProvenance) : "",
  };
  state.lastResult = result;
  state.lastEngineInput = input;
  state.displayRows = displayRowsFrom(result, form);
  if (state.loadA) {
    state.loadB = snapshotLoad(result, state.displayRows, form, "Load B");
  }
  renderResult(result, form);
  persist();
}

function exportOptions() {
  return {
    omitCoordinates: $("omitCoordinates").checked,
    omitLocation: $("omitLocation").checked,
    targetImpact: {
      targetId: state.targetPreset,
      groupMoa: state.groupMoa,
      includeWind: state.includeWindDrift,
    },
  };
}

function targetImpactSource() {
  if (state.loadA && state.loadB) {
    return {
      result: state.loadA.result,
      displayRows: state.loadA.displayRows,
    };
  }
  return {
    result: state.lastResult,
    displayRows: state.displayRows,
  };
}

function targetCardOptions() {
  const source = targetImpactSource();
  const result = source.result;
  const form = result?.displayForm || readForm();
  const loc = result ? locationForExport(result, exportOptions()) : { place: "", coordinates: "" };
  return {
    targetId: state.targetPreset,
    groupMoa: state.groupMoa,
    includeWind: state.includeWindDrift,
    windIsZero: !(Number(form.windSpeed) > 0),
    distanceUnit: form.distanceUnit,
    dropUnit: form.sightUnit,
    angularUnit: form.angularUnit,
    velocityUnit: form.velocityUnit,
    zeroRange: Number(form.zeroRange),
    maxRange: Number(form.maxRange),
    sightHeight: Number(form.sightHeight),
    rifleName: form.rifleName,
    ammunitionName: form.ammunitionName,
    dragModel: form.dragModel,
    bc: form.bc,
    mv: form.mv,
    omitLocation: $("omitLocation").checked,
    omitCoordinates: $("omitCoordinates").checked,
    place: loc.place,
    coordinates: loc.coordinates,
    impactRows: impactRowsFromDisplay(source.displayRows),
  };
}

function setTargetCardStatus(message) {
  state.targetCardStatus = message;
  if ($("targetCardStatus")) $("targetCardStatus").textContent = message;
  if ($("exportStatus")) $("exportStatus").textContent = message;
}

function renderTargetCardPrint() {
  const source = targetImpactSource();
  if (!source.result) return "";
  const html = targetPrintCardHtml(source.result, targetCardOptions());
  $("targetCardPrint").hidden = false;
  $("targetCardPrint").innerHTML = html;
  return html;
}

function clearPrintModes() {
  document.body.classList.remove("printing-target-card");
  document.body.classList.remove("print-pocket");
}

function printTargetCard() {
  if (!state.lastResult) return;
  renderTargetCardPrint();
  document.body.classList.remove("print-pocket");
  document.body.classList.add("printing-target-card");
  window.print();
}

function downloadTargetSvg() {
  const source = targetImpactSource();
  if (!source.result) return;
  const options = targetCardOptions();
  const svg = standaloneTargetSvg(source.result, options);
  const filename = targetImpactFilename(options, "svg");
  downloadBlob(filename, new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  setTargetCardStatus(`Downloaded ${filename} on this device.`);
}

function downloadTargetPng() {
  const source = targetImpactSource();
  if (!source.result) return;
  const options = targetCardOptions();
  const svg = standaloneTargetSvg(source.result, options);
  const filename = targetImpactFilename(options, "png");
  rasterizeSvgToPng(svg, 2).then((png) => {
    downloadBlob(filename, png);
    setTargetCardStatus(`Downloaded ${filename} on this device.`);
  }).catch(() => {
    setTargetCardStatus("Target PNG could not be created on this device.");
  });
}

function drawCardImage() {
  const result = state.lastResult;
  const rows = state.displayRows;
  const canvas = document.createElement("canvas");
  const width = 1200;
  const rowH = 22;
  const height = 550 + rows.length * rowH;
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
    result.truingProvenance || "",
    (() => {
      const loc = locationForExport(result, exportOptions());
      const text = [loc.place, loc.coordinates].filter(Boolean).join(" · ");
      return text ? `Location ${text}` : "";
    })(),
  ].filter(Boolean);
  lines.forEach((line, i) => ctx.fillText(line, 24, 32 + i * 22));
  let y = 260;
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
  const loaded = loadProfiles();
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

function setLocalWeatherStatus(text, isError = false) {
  const el = $("localWeatherStatus");
  el.textContent = text;
  el.classList.toggle("status-error", Boolean(isError));
  el.classList.toggle("help", !isError);
}

function setWeatherFetchError(text) {
  const el = $("weatherFetchError");
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = text;
}

function refreshWeatherStatus() {
  const cache = state.weatherCache;
  if (!cache) {
    $("weatherStatus").textContent = "No cached weather.";
    return;
  }
  $("weatherStatus").textContent = cachedWeatherSummary(cache);
  $("fetchedBox").hidden = false;
  $("weatherWindNote").textContent = "Weather wind is shown for judgment. Set wind speed and direction relative to the line of fire yourself. Gust is not inserted into the hold.";
  if (isWeatherStale(cache)) {
    $("weatherStatus").textContent += " This fetch is older than 60 minutes.";
  }
}

function clearPlaceSearchResults() {
  $("placeResults").innerHTML = "";
  $("placeResults").onclick = null;
}

function clearPlaceQueryAndResults() {
  $("placeQuery").value = "";
  clearPlaceSearchResults();
}

async function onSearchPlace() {
  try {
    const places = await searchPlaces(field("placeQuery"));
    $("placeResults").innerHTML = places.map((place, i) =>
      `<button type="button" data-place="${i}">${escapeHtml(placeSearchResultLabel(place))}</button>`
    ).join("") || "No places found.";
    $("placeResults").onclick = (event) => {
      const idx = event.target.getAttribute("data-place");
      if (idx == null) return;
      selectPlace(places[Number(idx)]);
    };
  } catch (err) {
    setWeatherFetchError(`Place search failed. ${err.message} Manual weather and ICAO standard remain available.`);
    refreshWeatherStatus();
  }
}

function selectPlace(place) {
  state.selectedPlace = place;
  $("selectedPlace").textContent = selectedPlaceLabel(place);
  $("latitude").value = formatCoordinate(place.latitude);
  $("longitude").value = formatCoordinate(place.longitude);
  const recent = loadPlaces().filter((p) => p.name !== place.name);
  recent.unshift(place);
  savePlaces(recent);
  renderRecent();
}

function renderRecent() {
  const places = loadPlaces();
  $("recentPlaces").innerHTML = places.length
    ? `Recent places: ${places.map((p) => escapeHtml(p.name)).join("; ")}`
    : "";
}

function syncSelectedPlaceFromCoordinates() {
  const next = selectedPlaceFromCoordinates(field("latitude"), field("longitude"));
  state.selectedPlace = next.place;
  $("selectedPlace").textContent = next.label;
  clearPlaceQueryAndResults();
  state.fetchError = "";
  setWeatherFetchError("");
}

async function onFetchWeather(options = {}) {
  const fromFill = options.latitude != null && options.longitude != null;
  const latitude = fromFill ? Number(options.latitude) : Number(field("latitude"));
  const longitude = fromFill ? Number(options.longitude) : Number(field("longitude"));
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (!fromFill && (field("latitude") === "" || field("longitude") === ""))) {
    state.fetchError = "Select a place or enter coordinates before fetching weather.";
    setWeatherFetchError(state.fetchError);
    refreshWeatherStatus();
    return;
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    state.fetchError = outOfRangeCoordinateMessage(state.weatherCache);
    setWeatherFetchError(state.fetchError);
    refreshWeatherStatus();
    return;
  }
  if (!fromFill && (!state.selectedPlace || formatCoordinate(state.selectedPlace.latitude) !== formatCoordinate(latitude) || formatCoordinate(state.selectedPlace.longitude) !== formatCoordinate(longitude))) {
    state.selectedPlace = {
      name: state.selectedPlace?.name && formatCoordinate(state.selectedPlace.latitude) === formatCoordinate(latitude) ? state.selectedPlace.name : "Entered coordinates",
      latitude,
      longitude,
    };
    $("selectedPlace").textContent = selectedPlaceLabel(state.selectedPlace);
  }
  try {
    const cache = await fetchWeather(latitude, longitude);
    state.fetchError = "";
    if (options.placeOnSuccess) selectPlace(options.placeOnSuccess);
    cache.placeName = state.selectedPlace?.name || options.placeOnSuccess?.name || "Entered coordinates";
    state.weatherCache = cache;
    state.weatherConfirmed = false;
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
    setWeatherFetchError("");
    setLocalWeatherStatus(LOCAL_WEATHER_IDLE);
    refreshWeatherStatus();
    clearResults();
    showValidation();
  } catch (err) {
    failedFetchKeepsLast(
      state.weatherConfirmed ? { atmosphereMode: field("atmosphereMode") } : { atmosphereMode: field("atmosphereMode") === "icao" ? "icao" : "manual" },
      state.weatherCache,
    );
    state.fetchError = weatherFetchFailureMessage(`${weatherFailureKeepDetail(state.weatherCache)} ${err.message}`);
    if (state.weatherFetchSource === "fill") {
      setWeatherFetchError("");
      refreshWeatherStatus();
    } else {
      setWeatherFetchError(state.fetchError);
      refreshWeatherStatus();
      if ($("localWeatherStatus") && /Local weather fill failed/.test($("localWeatherStatus").textContent)) {
        setLocalWeatherStatus(LOCAL_WEATHER_IDLE);
      }
    }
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

function syncTruingDropUnitLabel() {
  const label = $("truingDropUnitLabel");
  if (!label) return;
  if (field("truingDropUnit") === "angular") {
    label.textContent = field("angularUnit") === "MIL" ? "MIL" : "MOA";
  } else {
    label.textContent = field("sightUnit") === "cm" ? "cm" : "in";
  }
}

function clearTruingProvenance() {
  state.truingProvenance = null;
  state.truingSolution = null;
  if ($("truingSummary")) $("truingSummary").textContent = "";
  if ($("truingResult")) $("truingResult").hidden = true;
  if ($("truingStatus") && $("truingStatus").textContent.includes("applied")) {
    $("truingStatus").textContent = "";
  }
}

function observedDropPayload(form) {
  const unit = field("truingDropUnit") === "angular"
    ? (form.angularUnit === "MIL" ? "MIL" : "MOA")
    : (form.sightUnit === "cm" ? "cm" : "in");
  return { value: Number(field("truingDrop")), unit };
}

function runTruing() {
  const form = showValidation();
  if (!canCalculate(form) || $("calculate").disabled) {
    $("truingStatus").textContent = "Enter a complete, valid load before truing.";
    $("truingResult").hidden = true;
    return;
  }
  const range = Number(field("truingRange"));
  const drop = Number(field("truingDrop"));
  if (!Number.isFinite(range) || range <= 0 || field("truingRange") === "") {
    $("truingStatus").textContent = "Observed range must be greater than zero.";
    $("truingResult").hidden = true;
    return;
  }
  if (!Number.isFinite(drop) || field("truingDrop") === "") {
    $("truingStatus").textContent = "Enter the observed drop or come-up.";
    $("truingResult").hidden = true;
    return;
  }
  const input = toEngineInput(form);
  const rangeM = toMeters(range, form.distanceUnit);
  const solved = trueLoad(input, {
    solveFor: field("truingSolveFor"),
    rangeM,
    observedDrop: observedDropPayload(form),
  });
  if (!solved.ok) {
    state.truingSolution = null;
    $("truingStatus").textContent = solved.error;
    $("truingResult").hidden = true;
    return;
  }
  state.truingSolution = solved;
  const observed = {
    range: field("truingRange"),
    drop: field("truingDrop"),
    dropUnit: observedDropPayload(form).unit,
  };
  const record = truingRecordFromSolution(solved, form, observed);
  $("truingSummary").textContent = truingSolverSummary(record);
  $("truingStatus").textContent = "Truing matched the observed drop with the current atmosphere and engine.";
  $("truingResult").hidden = false;
}

function applyTruing() {
  if (!state.truingSolution) return;
  const form = readForm();
  const observed = {
    range: field("truingRange"),
    drop: field("truingDrop"),
    dropUnit: observedDropPayload(form).unit,
  };
  state.applyingTruing = true;
  if (state.truingSolution.solveFor === "mv") {
    $("mv").value = String(Number(fromMps(state.truingSolution.muzzleVelocityMps, form.velocityUnit).toPrecision(8)));
  } else {
    $("bc").value = String(Number(state.truingSolution.ballisticCoefficient.toPrecision(6)));
  }
  state.truingProvenance = truingRecordFromSolution(state.truingSolution, form, observed);
  $("truingStatus").textContent = "Solved value applied to the load.";
  calculate();
  state.applyingTruing = false;
}

async function onFillLocalWeather() {
  setLocalWeatherStatus("Requesting device location…");
  setWeatherFetchError("");
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    setLocalWeatherStatus(weatherFillFailureMessage("offline"), true);
    return;
  }
  if (!navigator.geolocation) {
    setLocalWeatherStatus(weatherFillFailureMessage("unsupported"), true);
    return;
  }
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const devicePlace = {
      name: "Device location",
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
    };
    clearPlaceSearchResults();
    const previousFetchedAt = state.weatherCache?.fetchedAt;
    state.weatherFetchSource = "fill";
    await onFetchWeather({
      latitude: devicePlace.latitude,
      longitude: devicePlace.longitude,
      placeOnSuccess: devicePlace,
    });
    state.weatherFetchSource = "";
    if (!state.fetchError) {
      state.localWeatherFilledAt = new Date().toISOString();
      clearPlaceQueryAndResults();
    }
    const outcome = localWeatherFillOutcome({
      fetchError: state.fetchError,
      cache: state.weatherCache,
      previousFetchedAt,
      filledAt: state.localWeatherFilledAt,
    });
    setLocalWeatherStatus(outcome, Boolean(state.fetchError) || /failed|not filled|not granted|does not provide/i.test(outcome));
    setWeatherFetchError("");
    refreshWeatherStatus();
  }, () => {
    setLocalWeatherStatus(weatherFillFailureMessage("denied"), true);
    setWeatherFetchError("");
  });
}

function engineInputFromPreset(preset, form) {
  const units = currentUnits();
  const next = {
    ...form,
    ammunitionName: preset.ammunitionName,
    caliber: String(fromMeters(toMeters(preset.caliberIn, "in"), units.caliberUnit)),
    weight: String(units.weightUnit === "g" ? preset.weightGr * 0.06479891 : preset.weightGr),
    dragModel: preset.dragModel,
    bc: String(preset.bc),
    mv: String(units.velocityUnit === "mps" ? preset.mvFps * 0.3048 : preset.mvFps),
    zeroRange: String(fromMeters(toMeters(preset.zeroYd, "yd"), units.distanceUnit)),
    sightHeight: String(fromMeters(toMeters(preset.sightIn, "in"), units.sightUnit)),
  };
  return { form: next, input: toEngineInput(next) };
}

function calculateSnapshot(form, input, label) {
  const outcome = calculateTrajectory(input);
  if (!outcome.ok) return outcome;
  const timestamp = new Date().toISOString();
  const result = {
    ...outcome.result,
    timestamp,
    displayUnits: input.displayUnits,
    displayForm: form,
  };
  return { ok: true, snapshot: snapshotLoad(result, displayRowsFrom(result, form), form, label) };
}

function pinLoadA() {
  if (!state.lastResult) {
    $("compareStatus").textContent = "Calculate a trajectory before pinning Load A.";
    return;
  }
  state.loadA = snapshotLoad(state.lastResult, state.displayRows, state.lastResult.displayForm || readForm(), "Load A (Baseline)");
  state.loadB = snapshotLoad(state.lastResult, state.displayRows, state.lastResult.displayForm || readForm(), "Load B");
  $("compareStatus").textContent = "Pinned current trajectory as Load A (Baseline).";
  renderResult(state.lastResult, state.lastResult.displayForm || readForm());
}

function runCompare() {
  if (!state.loadA) {
    $("compareStatus").textContent = "Pin Load A before overlaying Load B.";
    return;
  }
  const source = field("compareSource");
  const form = readForm();
  if (source === "current") {
    if (!state.lastResult) {
      $("compareStatus").textContent = "Calculate the current load before using it as Load B.";
      return;
    }
    state.loadB = snapshotLoad(state.lastResult, state.displayRows, state.lastResult.displayForm || form, "Load B");
  } else if (source === "profile") {
    const loaded = loadProfiles();
    const profile = loaded.profiles.find((p) => p.id === field("profileSelect"));
    if (!profileIsValid(profile)) {
      $("compareStatus").textContent = "Select a valid saved profile to use as Load B.";
      return;
    }
    const converted = convertProfileToUnits(profile, profileUnitsFromForm(form));
    if (!converted.ok) {
      $("compareStatus").textContent = converted.error;
      return;
    }
    const nextForm = { ...form, ...converted.profile };
    const built = calculateSnapshot(nextForm, toEngineInput(nextForm), "Load B");
    if (!built.ok) {
      $("compareStatus").textContent = built.error;
      return;
    }
    state.loadB = built.snapshot;
  } else {
    const preset = presetById(source);
    if (!preset) {
      $("compareStatus").textContent = "Choose a Load B source.";
      return;
    }
    const builtForm = engineInputFromPreset(preset, form);
    const built = calculateSnapshot(builtForm.form, builtForm.input, "Load B");
    if (!built.ok) {
      $("compareStatus").textContent = built.error;
      return;
    }
    state.loadB = built.snapshot;
  }
  $("compareStatus").textContent = "Load B is overlaid on the chart. Drop and drift deltas are Load B minus Load A.";
  renderResult(state.lastResult || state.loadB.result, (state.lastResult || state.loadB.result).displayForm || form);
}

function clearCompare() {
  state.loadA = null;
  state.loadB = null;
  state.comparisonRows = [];
  $("compareStatus").textContent = "";
  if (state.lastResult) renderResult(state.lastResult, state.lastResult.displayForm || readForm());
  else {
    $("compareCard").hidden = true;
    $("compareCard").innerHTML = "";
  }
}

function renderPocketPreview() {
  if (!state.lastResult) return "";
  const svg = buildPocketDopeSvg(state.lastResult, state.displayRows, exportOptions());
  $("pocketPreview").hidden = false;
  $("pocketPreview").innerHTML = svg;
  return svg;
}

function downloadPocket() {
  if (!state.lastResult) return;
  const svg = renderPocketPreview();
  downloadBlob("pocket-dope.svg", new Blob([svg], { type: "image/svg+xml" }));
  const img = new Image();
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.width || 360;
    canvas.height = img.height || 480;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    canvas.toBlob((png) => {
      if (png) downloadBlob("pocket-dope.png", png);
    });
    URL.revokeObjectURL(url);
  };
  img.src = url;
  $("exportStatus").textContent = "Pocket DOPE card created on this device.";
}

function bind() {
  $("resultCard").addEventListener("click", onResultCardClick);
  $("resultCard").addEventListener("keydown", onResultCardKeydown);
  $("resultCard").addEventListener("focusin", (event) => {
    const mark = event.target.closest(".impact-mark");
    if (!mark) return;
    const marks = [...$("resultCard").querySelectorAll(".impact-mark")];
    const index = marks.indexOf(mark);
    if (index >= 0) marks.forEach((item, i) => item.setAttribute("tabindex", i === index ? "0" : "-1"));
  });
  document.querySelectorAll("#inputs-panel input, #inputs-panel select").forEach((el) => {
    el.addEventListener("input", () => {
      if (el.id === "clickValue") {
        rerenderClicks();
        persist();
        return;
      }
      if (!isCalculationInput(el.id)) {
        if (el.id === "latitude" || el.id === "longitude") syncSelectedPlaceFromCoordinates();
        persist();
        return;
      }
      if (el.id === "atmosphereMode" && el.value !== "confirmed-fetch") state.weatherConfirmed = true;
      if (["temperature", "pressure", "humidity", "altitude", "pressureType"].includes(el.id) && field("atmosphereMode") === "confirmed-fetch") {
        state.weatherConfirmed = true;
        $("weatherConfirm").checked = true;
      }
      if ((el.id === "mv" || el.id === "bc") && !state.applyingTruing) clearTruingProvenance();
      state.lastTwistUnit = field("twistUnit");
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
    clearTruingProvenance();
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
  $("runTruing").addEventListener("click", runTruing);
  $("applyTruing").addEventListener("click", applyTruing);
  $("fillLocalWeather").addEventListener("click", onFillLocalWeather);
  $("pinLoadA").addEventListener("click", pinLoadA);
  $("runCompare").addEventListener("click", runCompare);
  $("clearCompare").addEventListener("click", clearCompare);
  $("searchPlace").addEventListener("click", onSearchPlace);
  $("fetchWeather").addEventListener("click", () => {
    state.weatherFetchSource = "fetch";
    onFetchWeather();
  });
  $("useDeviceLocation").addEventListener("click", () => {
    if (!navigator.geolocation) {
      $("weatherStatus").textContent = "This browser does not provide device location.";
      return;
    }
    navigator.geolocation.getCurrentPosition((pos) => {
      clearPlaceQueryAndResults();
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
    const loaded = loadProfiles();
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
      bcReference: field("bcReference") === "asm" ? "asm" : "icao",
      units: profileUnitsFromForm(readForm()),
    };
    if (!profileIsValid(profile)) {
      $("formErrors").textContent = "Profile is incomplete. Enter caliber, weight, BC, muzzle velocity, sight height, and zero range.";
      return;
    }
    loaded.profiles.push(profile);
    saveProfiles(loaded.profiles);
    refreshProfiles();
  });
  $("loadProfile").addEventListener("click", () => {
    const loaded = loadProfiles();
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
    clearTruingProvenance();
    clearResults();
    showValidation();
  });
  $("deleteProfile").addEventListener("click", () => {
    const loaded = loadProfiles();
    if (!loaded.ok) return;
    saveProfiles(loaded.profiles.filter((p) => p.id !== field("profileSelect")));
    state.corruptProfile = false;
    refreshProfiles();
    showValidation();
  });
  $("resetInputs").addEventListener("click", () => {
    resetInputs({ keepProfiles: true });
  });
  $("clearSession").addEventListener("click", () => {
    clearSession();
  });
  $("clearSessionPrivacy").addEventListener("click", () => {
    clearSession();
  });
  $("downloadSession").addEventListener("click", downloadSessionFile);
  $("importSession").addEventListener("change", onImportSessionFile);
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
  $("printCard").addEventListener("click", () => {
    clearPrintModes();
    window.print();
  });
  $("printTargetCard").addEventListener("click", printTargetCard);
  $("downloadTargetSvg").addEventListener("click", downloadTargetSvg);
  $("downloadTargetPng").addEventListener("click", downloadTargetPng);
  $("exportPocket").addEventListener("click", downloadPocket);
  $("printPocket").addEventListener("click", () => {
    if (!state.lastResult) return;
    renderPocketPreview();
    document.body.classList.remove("printing-target-card");
    document.body.classList.add("print-pocket");
    window.print();
  });
  window.addEventListener("afterprint", () => {
    clearPrintModes();
  });
}

function snapshotDefaultForm() {
  return {
    ...readForm(),
    spinDriftEnabled: $("spinDriftEnabled").checked,
    coriolisEnabled: $("coriolisEnabled").checked,
  };
}

function restorePrivacyExportDefaults() {
  $("omitCoordinates").checked = true;
  $("omitLocation").checked = true;
}

function clearLocationAndWeather() {
  state.weatherCache = null;
  state.weatherConfirmed = false;
  state.fetchError = "";
  state.selectedPlace = null;
  state.localWeatherFilledAt = "";
  $("placeQuery").value = "";
  $("latitude").value = "";
  $("longitude").value = "";
  $("selectedPlace").textContent = "No place selected.";
  $("fetchedBox").hidden = true;
  $("weatherConfirm").checked = false;
  $("staleAccept").checked = false;
  clearPlaceSearchResults();
  $("weatherStatus").textContent = "No cached weather.";
  setWeatherFetchError("");
  setLocalWeatherStatus(LOCAL_WEATHER_IDLE);
  renderRecent();
}

function resetInputs({ keepProfiles = true } = {}) {
  state.corruptStorage = false;
  state.corruptProfile = false;
  if (defaultFormSnapshot) applyForm(defaultFormSnapshot);
  $("profileName").value = "";
  $("loadPreset").value = "";
  $("windClock").value = "";
  $("truingRange").value = "";
  $("truingDrop").value = "";
  clearTruingProvenance();
  if (!keepProfiles) {
    clearSessionMemory();
    purgeLegacyLocalStorage();
  }
  clearLocationAndWeather();
  restorePrivacyExportDefaults();
  state.loadA = null;
  state.loadB = null;
  state.comparisonRows = [];
  state.vizTab = "trajectory";
  state.targetPreset = "idpa";
  state.groupMoa = 0;
  state.includeWindDrift = false;
  state.targetCardStatus = "";
  $("compareStatus").textContent = "";
  clearResults();
  refreshProfiles();
  state.lastUnits = currentUnits();
  state.lastTwistUnit = field("twistUnit");
  if ($("sessionStatus")) $("sessionStatus").textContent = "";
  showValidation();
}

function clearSession() {
  resetInputs({ keepProfiles: false });
  $("sessionStatus").textContent = "Session cleared. Profiles, inputs, weather, and results were removed from memory.";
}

function downloadSessionFile() {
  const payload = buildSessionExport({
    form: readForm(),
    profiles: loadProfiles().profiles,
    truingProvenance: state.truingProvenance,
  });
  const filename = sessionDownloadFilename(payload.profiles);
  downloadBlob(filename, new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  $("sessionStatus").textContent = `Session JSON created on this device as ${filename}. Weather coordinates are not included.`;
}

async function onImportSessionFile(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  if (file.size > 256 * 1024) {
    $("sessionStatus").textContent = "That file is larger than 256 KB. Choose a smaller session JSON file.";
    return;
  }
  let text;
  try {
    text = await file.text();
  } catch {
    $("sessionStatus").textContent = "That file could not be read. The current session was left unchanged.";
    return;
  }
  const parsed = parseSessionImport(text, { byteLength: file.size });
  if (!parsed.ok) {
    $("sessionStatus").textContent = sessionImportErrorMessage(parsed.error);
    return;
  }
  applyForm(parsed.session.form);
  saveProfiles(parsed.session.profiles);
  state.truingProvenance = parsed.session.truingProvenance;
  state.corruptProfile = false;
  state.weatherCache = null;
  state.weatherConfirmed = false;
  state.selectedPlace = null;
  $("latitude").value = "";
  $("longitude").value = "";
  $("placeQuery").value = "";
  $("selectedPlace").textContent = "No place selected.";
  clearPlaceSearchResults();
  $("weatherStatus").textContent = "No cached weather.";
  $("fetchedBox").hidden = true;
  refreshProfiles();
  clearResults();
  state.lastUnits = currentUnits();
  state.lastTwistUnit = field("twistUnit");
  showValidation();
  $("sessionStatus").textContent = "Session JSON imported into memory for this visit.";
}

let lastHelpView = null;

function syncHelpView() {
  const hash = globalThis.location && globalThis.location.hash;
  const showHelp = isHelpHash(hash);
  const view = showHelp ? "help" : "calculator";
  applyHelpView(document, showHelp, {
    hash,
    focus: lastHelpView !== null && lastHelpView !== view,
    scrollTo: (x, y) => window.scrollTo(x, y),
  });
  lastHelpView = view;
}

function bindHelpView() {
  window.addEventListener("hashchange", syncHelpView);
}

function init() {
  purgeLegacyLocalStorage();
  defaultFormSnapshot = snapshotDefaultForm();
  restorePrivacyExportDefaults();
  refreshProfiles();
  renderRecent();
  refreshWeatherStatus();
  bind();
  bindHelpView();
  syncHelpView();
  state.lastUnits = currentUnits();
  state.lastTwistUnit = field("twistUnit");
  if (!field("clickValue")) $("clickValue").value = field("angularUnit") === "MIL" ? "0.1" : "0.25";
  showValidation();
  registerServiceWorker();
}

init();
