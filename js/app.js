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
import { presetOverwrites, resolvedHumidityPercent } from "./form-units.js";
import { convertProfileToUnits, profileUnitsFromForm } from "./profiles.js";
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
  if (preset === "us") {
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
    $("temperature").value = "59";
    $("pressure").value = "29.92";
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
    $("temperature").value = "15";
    $("pressure").value = "1013.25";
    $("sightHeight").value = "3.81";
  } else if (preset === "mixed") {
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
  }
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
  return result.rows.map((row) => ({
    range: formatRange(row.rangeM, form.distanceUnit),
    drop: formatDrop(row.dropM, form.sightUnit),
    elevation: formatAngle(row.elevation),
    windHold: row.windHold == null ? "" : `${formatAngle(Math.abs(row.windHold))}${Math.abs(row.lateralM) < 1e-6 ? "" : row.lateralM < 0 ? " R" : " L"}`,
    lateralM: row.lateralM,
    velocity: formatVelocity(row.velocityMps, form.velocityUnit),
    energy: formatEnergy(row.energyJ, form.energyUnit),
    timeS: formatTof(row.timeS),
    isZeroRow: row.isZeroRow,
  }));
}

function renderResult(result, form) {
  const wind = Number(form.windSpeed) > 0;
  const rowsHtml = result.rows.map((row, i) => {
    const d = state.displayRows[i];
    return `<tr class="${row.isZeroRow ? "zero" : ""}">
      <td>${d.range}${row.isZeroRow ? ' <span class="zero-label">zero</span>' : ""}</td>
      <td>${d.drop}</td>
      <td>${d.elevation}</td>
      ${wind ? `<td>${d.windHold}</td>` : ""}
      <td>${d.velocity}</td>
      <td>${d.energy}</td>
      <td>${d.timeS}</td>
    </tr>`;
  }).join("");

  const weather = result.weather || {};
  $("resultCard").innerHTML = `
    <p class="disclaimer">${result.estimateStatement} ${result.omissionStatement}</p>
    <h3>Zero confirmation</h3>
    <p>${result.zero.confirmed
      ? `At the zero range, calculated drop relative to the line of sight is ${formatDrop(result.zero.dropM, form.sightUnit)} ${escapeHtml(form.sightUnit)}, within the numerical tolerance, for sight height ${escapeHtml(form.sightHeight)} ${escapeHtml(form.sightUnit)}, zero range ${escapeHtml(form.zeroRange)} ${escapeHtml(form.distanceUnit)}, and the atmosphere shown.`
      : "Zero confirmation failed."}</p>
    <p>Zero correction: ${formatAngle(result.zero.zeroCorrection)} ${form.angularUnit === "MIL" ? "milliradian" : "MOA"} above the line of sight of this shot. The zero is solved on the current line of sight, including the shooting angle. A shooter who is already zeroed on that line of sight dials or holds the come-up from this zero.</p>
    <p>Atmosphere is held at the firing-point density and speed of sound for the whole flight.</p>
    <h3>Atmosphere</h3>
    <p>${result.atmosphereLabel}. Density ${result.atmosphere.densityKgM3.toFixed(4)} kg/m³. Speed of sound ${result.atmosphere.speedOfSoundMps.toFixed(2)} m/s. Density altitude ${formatDensityAltitude(result.atmosphere.densityAltitudeM, form.distanceUnit)}.</p>
    <p>Station pressure used: ${(result.atmosphere.stationPressurePa / 100).toFixed(2)} hPa.
      ${result.atmosphere.seaLevelPressurePa != null ? ` Sea-level pressure: ${(result.atmosphere.seaLevelPressurePa / 100).toFixed(2)} hPa.` : ""}
      ${result.atmosphere.conversionApplied ? " Sea-level pressure was converted to station pressure with altitude." : " Altitude was not applied a second time."}</p>
    <h3>Range table</h3>
    <p>Drop is relative to the line of sight. Positive drop is below the line of sight. Angular unit: ${form.angularUnit === "MIL" ? "milliradian" : "true MOA"}. Distance unit: ${escapeHtml(form.distanceUnit)}. Shooting angle ${escapeHtml(form.shootingAngle || 0)}°. Ranges are ${form.distanceBasis === "horizontal" ? "horizontal" : "line-of-sight"}.</p>
    <p>${ROUNDING_STATEMENT}</p>
    <p>${result.energyStatement} ${result.headwindStatement}</p>
    <table>
      <thead>
        <tr>
          <th>Range (${form.distanceUnit})</th>
          <th>Drop below LOS (+) (${escapeHtml(form.sightUnit)})</th>
          <th>Come-up (${escapeHtml(form.angularUnit)})</th>
          ${wind ? `<th>Wind hold (${escapeHtml(form.angularUnit)}, R/L)</th>` : ""}
          <th>Velocity (${form.velocityUnit})</th>
          <th>Calculated energy (${form.energyUnit})</th>
          <th>Time of flight (s)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <h3>Inputs and model</h3>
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
${result.omissionStatement}
${result.estimateStatement}</div>
    <p class="help">Chronograph error, BC uncertainty, atmosphere error, and wind error move the result. Version 1 omits spin drift, Coriolis, and aerodynamic jump.</p>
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
  ctx.fillText(`Range (${form.distanceUnit || ""})    Drop (${form.sightUnit || ""})    Come-up (${form.angularUnit || ""})    Wind    Velocity (${form.velocityUnit || ""})    Energy (${form.energyUnit || ""})    TOF (s)`, 24, y);
  y += rowH;
  for (const row of rows) {
    const mark = row.isZeroRow ? "  ZERO" : "";
    ctx.fillText(`${row.range}    ${row.drop}    ${row.elevation}    ${row.windHold || "-"}    ${row.velocity}    ${row.energy}    ${row.timeS}${mark}`, 24, y);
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

function bind() {
  document.querySelectorAll("input, select").forEach((el) => {
    el.addEventListener("input", () => {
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
    const prev = currentUnits();
    const preset = field("unitPreset");
    applyPreset(preset);
    convertChangedUnits(prev, currentUnits(), presetOverwrites(preset));
    state.lastUnits = currentUnits();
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
  showValidation();
}

init();
