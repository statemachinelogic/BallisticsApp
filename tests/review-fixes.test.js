import test from "node:test";
import assert from "node:assert/strict";
import { calculateTrajectory } from "../engine/index.js";
import { CASE_308 } from "./helpers.js";
import { buildCsv, buildPdf, buildXlsx, locationForExport } from "../js/export.js";
import { buildPocketDopeSvg, wrapWords } from "../js/pocket.js";
import { formatTruingProvenance, truingRecordFromSolution } from "../js/truing-note.js";
import {
  cachedWeatherSummary,
  formatCoordinate,
  formatCoordinates,
  joinWeatherStatus,
  localWeatherFillOutcome,
  localWeatherFillPlaceState,
  outOfRangeCoordinateMessage,
  placeSearchResultLabel,
  selectedPlaceFromCoordinates,
  selectedPlaceLabel,
  weatherFailureKeepDetail,
  weatherFetchFailureMessage,
  weatherFillFailureMessage,
  weatherProvenanceForResult,
} from "../js/weather.js";
import { buildSessionExport, parseSessionImport } from "../js/session-file.js";
import { pocketHoldHeader } from "../js/pocket.js";
import { truingSolverSummary } from "../js/truing-note.js";
import { canCalculate } from "../js/validate.js";
import fs from "node:fs";

const yd = 0.9144;
const inch = 0.0254;

function displayRows(result) {
  return result.rows.map((row) => ({
    range: (row.rangeM / yd).toFixed(0),
    drop: (row.dropM / inch).toFixed(1),
    elevation: row.elevation.toFixed(1),
    elevationClicks: String(Math.round(row.elevation / 0.25)),
    windHold: row.windHold == null ? "" : row.windHold.toFixed(1),
    windClicks: row.windHold == null ? "" : "1",
    velocity: (row.velocityMps / 0.3048).toFixed(0),
    energy: "1",
    timeS: row.timeS.toFixed(3),
    isZeroRow: row.isZeroRow,
    mach: row.mach,
  }));
}

test("truing provenance records original and trued muzzle velocity", () => {
  const record = truingRecordFromSolution(
    { ok: true, solveFor: "mv", muzzleVelocityMps: 2600 * 0.3048 },
    { mv: "2480", velocityUnit: "fps", distanceUnit: "yd" },
    { range: "900", drop: "306.5", dropUnit: "in" },
  );
  const text = formatTruingProvenance(record);
  assert.match(text, /Trued MV: 2600 ft\/s/);
  assert.match(text, /original: 2480 ft\/s/);
  assert.match(text, /306.5 in @ 900 yd/);
});

test("fetched weather still requires confirmation before calculate", () => {
  assert.equal(canCalculate({
    zeroRange: "100",
    sightHeight: "1.5",
    caliber: "0.308",
    weight: "175",
    bc: "0.505",
    mv: "2600",
    maxRange: "500",
    step: "25",
    dragModel: "G1",
    distanceUnit: "yd",
    sightUnit: "in",
    caliberUnit: "in",
    weightUnit: "gr",
    velocityUnit: "fps",
    windUnit: "mph",
    windSpeed: "0",
    shootingAngle: "0",
    atmosphereMode: "fetched-unconfirmed",
    temperature: "59",
    pressure: "29.92",
  }), false);
});

test("ELR exports use the dynamic omission statement and keep lateral holds at zero wind", () => {
  const outcome = calculateTrajectory({
    ...CASE_308,
    maxRangeM: 1000 * yd,
    stepM: 100 * yd,
    spinDriftEnabled: true,
    twistInPerTurn: 10,
    twistDirection: "right",
    bulletLengthM: 1.24 * inch,
    coriolisEnabled: true,
    latitudeDeg: 45,
    azimuthDeg: 0,
  });
  assert.equal(outcome.ok, true, outcome.error);
  const result = {
    ...outcome.result,
    timestamp: "2026-12-20T03:50:00.000Z",
    displayUnits: { distanceUnit: "yd", dropUnit: "in", velocityUnit: "fps", energyUnit: "ftlbf" },
    displayForm: { mv: "2700", velocityUnit: "fps", windSpeed: "0", bc: "0.475", dragModel: "G1", zeroRange: "100", distanceUnit: "yd" },
    weather: { source: "standard" },
  };
  const rows = displayRows(result);
  const csv = buildCsv(result, rows, {});
  const pdf = buildPdf(result, rows, {});
  const xlsx = buildXlsx(result, rows, {});
  assert.match(result.omissionStatement, /Spin drift is included/);
  assert.match(result.omissionStatement, /Coriolis is included/);
  assert.equal(csv.includes("Spin drift and Coriolis are not included"), false);
  assert.match(csv, /Spin drift is included/);
  assert.match(csv, /lateral_hold_MOA/);
  assert.match(pdf, /Spin drift is included/);
  assert.match(pdf, /Lateral/);
  assert.ok(xlsx.length > 100);
  assert.ok(result.rows.at(-1).windHold != null);
});

test("pocket DOPE wraps ELR omission text on word boundaries and labels MV units", () => {
  const wrapped = wrapWords("Spin drift is included (Miller Sg 1.82, right-hand twist). Coriolis is not included.", 28);
  assert.equal(wrapped.some((line) => line.endsWith("Cor") || line.startsWith("iolis")), false);
  assert.ok(wrapped.join(" ").includes("Coriolis is not included."));
  const svg = buildPocketDopeSvg({
    omissionStatement: "Spin drift is included (Miller Sg 1.82, right-hand twist). Coriolis is not included.",
    angularUnit: "MOA",
    spinDrift: { sg: 1.82 },
    displayForm: { mv: "2600", velocityUnit: "fps", windSpeed: "0", zeroRange: "100", distanceUnit: "yd", bc: "0.505", dragModel: "G1" },
  }, [{
    range: "500",
    elevation: "12.3",
    elevationClicks: "49",
    windHold: "0.5 L",
    windClicks: "2",
    velocity: "1800",
    mach: 1.6,
    isZeroRow: false,
  }]);
  assert.match(svg, /MV 2600 ft\/s/);
  assert.match(svg, /Coriolis is not included/);
  assert.equal(svg.includes("Cor</text>"), false);
  assert.match(svg, /Spin \/ clk/);
});

test("truing solver summary states original and trued values once", () => {
  const record = truingRecordFromSolution(
    { ok: true, solveFor: "mv", muzzleVelocityMps: 2600 * 0.3048 },
    { mv: "2480", velocityUnit: "fps", distanceUnit: "yd" },
    { range: "875", drop: "283.5", dropUnit: "in" },
  );
  const text = truingSolverSummary(record);
  assert.equal(text, "Trued MV: 2600 ft/s (original: 2480 ft/s, observed 283.5 in @ 875 yd)");
  assert.equal(text.split("original").length, 2);
});

test("truing provenance survives a session JSON round-trip", () => {
  const provenance = { solveFor: "mv", originalLabel: "2480 ft/s", truedLabel: "2600 ft/s" };
  const exported = buildSessionExport({
    form: { mv: "2600", dragModel: "G1", bcReference: "icao" },
    profiles: [],
    truingProvenance: provenance,
  });
  const loaded = parseSessionImport(JSON.stringify(exported));
  assert.equal(loaded.ok, true);
  assert.equal(loaded.session.form.mv, "2600");
  assert.deepEqual(loaded.session.truingProvenance, provenance);
});

test("failed local weather fill does not report success from an older cache", () => {
  const text = localWeatherFillOutcome({
    fetchError: "Weather fetch failed. Last confirmed or cached values were kept.",
    cache: { provider: "Open-Meteo", fetchedAt: 1 },
    previousFetchedAt: 1,
  });
  assert.match(text, /failed|did not complete|not filled/i);
  assert.equal(text.includes("Filled"), false);
  assert.equal((text.match(/Weather fetch failed/gi) || []).length, 0);
  assert.match(text, /^Local weather fill failed — /);
});

test("pocket DOPE hold header distinguishes spin drift and ELR", () => {
  assert.equal(pocketHoldHeader({ spinDrift: { sg: 1.8 } }, { windSpeed: "0" }), "Spin / clk");
  assert.equal(pocketHoldHeader({ spinDrift: { sg: 1.8 }, coriolis: { latitudeDeg: 45 } }, { windSpeed: "0" }), "ELR / clk");
  assert.equal(pocketHoldHeader({}, { windSpeed: "10" }), "Wind / clk");
});

test("weather status messages keep a separator between error and cache text", () => {
  assert.equal(joinWeatherStatus("Failed to fetch", "Last fetch 1 minute ago from Open-Meteo."), "Failed to fetch. Last fetch 1 minute ago from Open-Meteo.");
  assert.match(weatherFillFailureMessage("api", "Failed to fetch"), /failed to fetch\. Manual weather/);
  assert.equal(
    weatherFillFailureMessage("api", "Weather fetch failed. Last confirmed or cached values were kept. ICAO standard was not substituted. Failed to fetch."),
    "Local weather fill failed — last confirmed or cached values were kept. ICAO standard was not substituted. Failed to fetch. Manual weather and ICAO standard remain available.",
  );
  assert.equal(
    weatherFillFailureMessage("api", "Weather fetch failed — last confirmed or cached values were kept. ICAO standard was not substituted. Failed to fetch. Manual weather and ICAO standard remain available."),
    "Local weather fill failed — last confirmed or cached values were kept. ICAO standard was not substituted. Failed to fetch. Manual weather and ICAO standard remain available.",
  );
  assert.equal(
    weatherFetchFailureMessage("Last confirmed or cached values were kept. ICAO standard was not substituted. Failed to fetch."),
    "Weather fetch failed — last confirmed or cached values were kept. ICAO standard was not substituted. Failed to fetch. Manual weather and ICAO standard remain available.",
  );
});

test("failed weather wording distinguishes cached weather from current atmosphere inputs", () => {
  assert.equal(
    weatherFailureKeepDetail({ provider: "Open-Meteo" }),
    "Last confirmed or cached values were kept. ICAO standard was not substituted.",
  );
  assert.equal(
    weatherFailureKeepDetail(null),
    "Current atmosphere inputs were kept. ICAO standard was not substituted.",
  );
  assert.equal(
    weatherFetchFailureMessage(`${weatherFailureKeepDetail(null)} Failed to fetch.`),
    "Weather fetch failed — current atmosphere inputs were kept. ICAO standard was not substituted. Failed to fetch. Manual weather and ICAO standard remain available.",
  );
  assert.equal(
    weatherFillFailureMessage("api", weatherFetchFailureMessage(`${weatherFailureKeepDetail(null)} Failed to fetch.`)),
    "Local weather fill failed — current atmosphere inputs were kept. ICAO standard was not substituted. Failed to fetch. Manual weather and ICAO standard remain available.",
  );
  assert.equal(
    weatherFetchFailureMessage(`${weatherFailureKeepDetail({ provider: "Open-Meteo" })} Failed to fetch.`),
    "Weather fetch failed — last confirmed or cached values were kept. ICAO standard was not substituted. Failed to fetch. Manual weather and ICAO standard remain available.",
  );
});

test("failed Fill local weather leaves typed latitude, longitude, place, and Recent places untouched", () => {
  const previous = {
    selectedPlace: { name: "Typed range", latitude: 39.1, longitude: -104.8 },
    latitude: "39.1",
    longitude: "-104.8",
    recentPlaces: [{ name: "Typed range", latitude: 39.1, longitude: -104.8 }],
  };
  const failed = localWeatherFillPlaceState({
    fetchError: "Weather fetch failed — current atmosphere inputs were kept.",
    devicePlace: { name: "Device location", latitude: 39.74, longitude: -104.99 },
    previous,
  });
  assert.deepEqual(failed, previous);
  const succeeded = localWeatherFillPlaceState({
    fetchError: "",
    devicePlace: { name: "Device location", latitude: 39.74, longitude: -104.99 },
    previous,
  });
  assert.equal(succeeded.selectedPlace.name, "Device location");
  assert.equal(succeeded.latitude, "39.74");
  assert.equal(succeeded.longitude, "-104.99");
  assert.equal(succeeded.recentPlaces[0].name, "Device location");
  assert.equal(succeeded.recentPlaces[1].name, "Typed range");
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const fillFn = app.slice(app.indexOf("async function onFillLocalWeather"), app.indexOf("function engineInputFromPreset"));
  assert.match(fillFn, /placeOnSuccess: devicePlace/);
  assert.equal(fillFn.includes("selectPlace("), false);
});

test("out-of-range latitude or longitude uses cache-aware keep wording", () => {
  assert.equal(
    outOfRangeCoordinateMessage(null),
    "Latitude must be between -90 and 90, and longitude between -180 and 180. Current atmosphere inputs were kept. ICAO standard was not substituted.",
  );
  assert.equal(
    outOfRangeCoordinateMessage({ provider: "Open-Meteo" }),
    "Latitude must be between -90 and 90, and longitude between -180 and 180. Last confirmed or cached values were kept. ICAO standard was not substituted.",
  );
  assert.equal(outOfRangeCoordinateMessage(null).includes("Last confirmed values were kept"), false);
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /outOfRangeCoordinateMessage\(state\.weatherCache\)/);
  assert.match(app, /setWeatherFetchError\(state\.fetchError\)/);
});

test("manual latitude and longitude edits keep the selected-place label in sync", () => {
  assert.deepEqual(selectedPlaceFromCoordinates("39.1", "-104.8"), {
    label: "Entered coordinates: 39.1000, -104.8000",
    place: { name: "Entered coordinates", latitude: 39.1, longitude: -104.8 },
  });
  assert.deepEqual(selectedPlaceFromCoordinates("39.7392", "-104.9903"), {
    label: "Entered coordinates: 39.7392, -104.9903",
    place: { name: "Entered coordinates", latitude: 39.7392, longitude: -104.9903 },
  });
  assert.deepEqual(selectedPlaceFromCoordinates("", "-104.8"), {
    label: "No place selected.",
    place: null,
  });
  assert.deepEqual(selectedPlaceFromCoordinates("39.1", ""), {
    label: "No place selected.",
    place: null,
  });
  assert.deepEqual(selectedPlaceFromCoordinates("91", "-104.8"), {
    label: "No place selected.",
    place: null,
  });
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /el\.id === "latitude" \|\| el\.id === "longitude"/);
  assert.match(app, /syncSelectedPlaceFromCoordinates\(\)/);
  const syncFn = app.slice(app.indexOf("function syncSelectedPlaceFromCoordinates"), app.indexOf("async function onFetchWeather"));
  assert.equal(syncFn.includes("savePlaces"), false);
  assert.equal(syncFn.includes("selectPlace("), false);
});

test("cached weather summary names the coordinates the observation was fetched for", () => {
  const now = Date.parse("2026-12-20T14:00:00.000Z");
  const cache = {
    provider: "Open-Meteo",
    fetchedAt: now - 1000,
    observationTime: "2026-12-20T07:00",
    elevationM: 1609,
    weatherWindSpeedMps: 3.42,
    weatherWindFromDeg: 182,
    weatherGustMps: 4.9,
    latitude: 39.7392,
    longitude: -104.9903,
    placeName: "Entered coordinates",
  };
  const summary = cachedWeatherSummary(cache, now);
  assert.match(summary, /^Last fetch less than a minute ago from Open-Meteo for 39\.7392, -104\.9903\./);
  assert.match(summary, /Observation 2026-12-20T07:00/);
  assert.equal(summary.includes("39.1"), false);
  assert.equal(summary.includes("-104.8"), false);
  const named = cachedWeatherSummary({ ...cache, placeName: "Denver, Colorado, United States" }, now);
  assert.match(named, /from Open-Meteo for Denver, Colorado, United States \(39\.7392, -104\.9903\)\./);
});

test("coordinate formatting stays consistent across search results, selected-place label, and cached summary", () => {
  const place = { name: "Denver, Colorado, United States", latitude: 39.7392358, longitude: -104.990251 };
  assert.equal(formatCoordinates(39.1, -104.8), "39.1000, -104.8000");
  assert.equal(formatCoordinates(place.latitude, place.longitude), "39.7392, -104.9903");
  assert.equal(placeSearchResultLabel(place), "Denver, Colorado, United States (39.7392, -104.9903)");
  assert.equal(selectedPlaceLabel(place), "Denver, Colorado, United States: 39.7392, -104.9903");
  assert.equal(selectedPlaceFromCoordinates("39.1", "-104.8").label, "Entered coordinates: 39.1000, -104.8000");
  const summary = cachedWeatherSummary({
    provider: "Open-Meteo",
    fetchedAt: Date.now(),
    observationTime: "2026-12-20T08:00",
    elevationM: 1609,
    weatherWindSpeedMps: 3,
    weatherWindFromDeg: 180,
    weatherGustMps: 4,
    latitude: place.latitude,
    longitude: place.longitude,
    placeName: place.name,
  });
  assert.match(summary, /for Denver, Colorado, United States \(39\.7392, -104\.9903\)/);
  assert.equal(locationForExport({ weather: { placeName: place.name, latitude: place.latitude, longitude: place.longitude } }, {}).coordinates, "39.7392, -104.9903");
});

test("manual latitude and longitude edits clear stale place search results", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const syncFn = app.slice(app.indexOf("function syncSelectedPlaceFromCoordinates"), app.indexOf("async function onFetchWeather"));
  assert.match(syncFn, /clearPlaceQueryAndResults\(\)/);
  const fillFn = app.slice(app.indexOf("async function onFillLocalWeather"), app.indexOf("function engineInputFromPreset"));
  assert.match(fillFn, /clearPlaceSearchResults\(\)/);
  const useLocationStart = app.indexOf('$("useDeviceLocation").addEventListener');
  const useLocation = app.slice(useLocationStart, app.indexOf('$("weatherConfirm").addEventListener'));
  assert.match(useLocation, /clearPlaceQueryAndResults\(\)/);
  const clearFn = app.slice(app.indexOf("function clearPlaceQueryAndResults"), app.indexOf("async function onSearchPlace"));
  assert.match(clearFn, /clearPlaceSearchResults\(\)/);
});

test("programmatic latitude and longitude writes use 4-decimal formatCoordinate values", () => {
  assert.equal(formatCoordinate(39.73915), "39.7392");
  assert.equal(formatCoordinate(-104.9847), "-104.9847");
  assert.equal(formatCoordinate(39.1), "39.1000");
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const selectFn = app.slice(app.indexOf("function selectPlace"), app.indexOf("function renderRecent"));
  assert.match(selectFn, /\$\("latitude"\)\.value = formatCoordinate\(place\.latitude\)/);
  assert.match(selectFn, /\$\("longitude"\)\.value = formatCoordinate\(place\.longitude\)/);
  const fetchFn = app.slice(app.indexOf("async function onFetchWeather"), app.indexOf("function switchPreset"));
  assert.match(fetchFn, /formatCoordinate\(state\.selectedPlace\.latitude\) !== formatCoordinate\(latitude\)/);
  const syncFn = app.slice(app.indexOf("function syncSelectedPlaceFromCoordinates"), app.indexOf("async function onFetchWeather"));
  assert.equal(syncFn.includes("formatCoordinate"), false);
});

test("manual coordinate edits clear the Place name box", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const syncFn = app.slice(app.indexOf("function syncSelectedPlaceFromCoordinates"), app.indexOf("async function onFetchWeather"));
  assert.match(syncFn, /clearPlaceQueryAndResults\(\)/);
  assert.match(syncFn, /setWeatherFetchError\(""\)/);
  const fillFn = app.slice(app.indexOf("async function onFillLocalWeather"), app.indexOf("function engineInputFromPreset"));
  assert.match(fillFn, /clearPlaceQueryAndResults\(\)/);
  const useLocationStart = app.indexOf('$("useDeviceLocation").addEventListener');
  const useLocation = app.slice(useLocationStart, app.indexOf('$("weatherConfirm").addEventListener'));
  assert.match(useLocation, /clearPlaceQueryAndResults\(\)/);
  const resetStart = app.indexOf('$("resetInputs").addEventListener');
  const resetFn = app.slice(resetStart, app.indexOf('$("clearSession").addEventListener'));
  assert.match(resetFn, /resetInputs\(\{ keepProfiles: true \}\)/);
  const resetImpl = app.slice(app.indexOf("function resetInputs"), app.indexOf("function clearSession"));
  const clearLocation = app.slice(app.indexOf("function clearLocationAndWeather"), app.indexOf("function resetInputs"));
  assert.match(resetImpl, /clearLocationAndWeather\(\)/);
  assert.match(clearLocation, /\$\("placeQuery"\)\.value = ""/);
  assert.match(clearLocation, /clearPlaceSearchResults\(\)/);
  assert.match(clearLocation, /setWeatherFetchError\(""\)/);
  assert.match(clearLocation, /No place selected/);
});

test("result and export location stay tied to weatherCache when coordinates are edited after a fetch", () => {
  const weatherCache = {
    provider: "Open-Meteo",
    fetchedAt: Date.parse("2026-12-20T15:00:00.000Z"),
    placeName: "Denver, Colorado, United States",
    latitude: 39.7392,
    longitude: -104.9903,
  };
  const provenance = weatherProvenanceForResult({
    atmosphereMode: "confirmed-fetch",
    weatherCache,
    selectedPlace: { name: "Entered coordinates", latitude: 39.1, longitude: -104.8 },
  });
  assert.equal(provenance.placeName, "Denver, Colorado, United States");
  assert.equal(provenance.latitude, 39.7392);
  assert.equal(provenance.longitude, -104.9903);
  const outcome = calculateTrajectory(CASE_308);
  const result = {
    ...outcome.result,
    timestamp: "2026-12-20T15:00:00.000Z",
    displayUnits: { distanceUnit: "yd", dropUnit: "in", velocityUnit: "fps", energyUnit: "ftlbf" },
    displayForm: { mv: "2700", velocityUnit: "fps", windSpeed: "0", bc: "0.475", dragModel: "G1", zeroRange: "100", distanceUnit: "yd" },
    weather: provenance,
  };
  const rows = displayRows(result);
  const csv = buildCsv(result, rows, {});
  const pdf = buildPdf(result, rows, {});
  const svg = buildPocketDopeSvg(result, rows, {});
  assert.match(csv, /39\.7392, -104\.9903/);
  assert.equal(csv.includes("39.1000"), false);
  assert.equal(csv.includes("39.1, -104.8"), false);
  assert.match(pdf, /39\.7392, -104\.9903/);
  assert.match(svg, /39\.7392, -104\.9903/);
  assert.equal(locationForExport(result, {}).coordinates, "39.7392, -104.9903");
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const calculateFn = app.slice(app.indexOf("function calculate()"), app.indexOf("function exportOptions()"));
  assert.match(calculateFn, /weatherProvenanceForResult/);
  assert.equal(calculateFn.includes("selectedPlace"), false);
});
