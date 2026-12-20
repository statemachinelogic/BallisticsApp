import test from "node:test";
import assert from "node:assert/strict";
import { validateForm, canCalculate } from "../js/validate.js";
import { profileIsValid, purgeLegacyLocalStorage, loadProfiles, saveProfiles, clearSessionMemory } from "../js/storage.js";
import { failedFetchKeepsLast, isWeatherStale } from "../js/weather.js";
import { buildCsv, buildPdf, buildXlsx, pdfSafe } from "../js/export.js";
import { formatRange } from "../js/format.js";
import { isCalculationInput } from "../js/form-units.js";
import { calculateTrajectory } from "../engine/index.js";
import { CASE_308 } from "./helpers.js";
import { formatDrop } from "../js/format.js";
import { presetOverwrites, resolvedHumidityPercent } from "../js/form-units.js";
import { convertProfileToUnits, profileBcReference } from "../js/profiles.js";
import { escapeHtml } from "../js/escape.js";

function memoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const validForm = {
  zeroRange: "100",
  sightHeight: "1.5",
  caliber: "0.308",
  weight: "168",
  bc: "0.475",
  mv: "2700",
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
  atmosphereMode: "icao",
};

test("required fields keep calculate disabled", () => {
  assert.equal(canCalculate({ ...validForm, caliber: "" }), false);
  assert.equal(canCalculate(validForm), true);
});

test("wind without direction is refused", () => {
  const result = validateForm({ ...validForm, windSpeed: "10", windDirection: "" });
  assert.equal(result.ok, false);
});

test("unconfirmed fetched weather is refused", () => {
  assert.equal(canCalculate({ ...validForm, atmosphereMode: "fetched-unconfirmed", temperature: "59", pressure: "29.92" }), false);
});

test("stale weather needs acceptance", () => {
  assert.equal(isWeatherStale({ fetchedAt: Date.now() - 61 * 60 * 1000 }), true);
  assert.equal(canCalculate({ ...validForm, atmosphereMode: "confirmed-fetch", temperature: "70", pressure: "29.8", weatherStale: true, staleAccepted: false }), false);
});

test("failed fetch does not switch to ICAO", () => {
  const kept = failedFetchKeepsLast({ atmosphereMode: "manual" }, { provider: "Open-Meteo" });
  assert.equal(kept.switchedToIcao, false);
  assert.equal(kept.atmosphereMode, "manual");
});

test("legacy ballistics.v1 localStorage keys are purged on init", () => {
  const storage = memoryStorage();
  storage.setItem("ballistics.v1.inputs", "{not json");
  storage.setItem("ballistics.v1.profiles", "[]");
  storage.setItem("unrelated", "keep");
  const result = purgeLegacyLocalStorage(storage);
  assert.equal(result.ok, true);
  assert.equal(storage.getItem("ballistics.v1.inputs"), null);
  assert.equal(storage.getItem("ballistics.v1.profiles"), null);
  assert.equal(storage.getItem("unrelated"), "keep");
});

test("profiles stay in the in-memory session store", () => {
  clearSessionMemory();
  saveProfiles([{ id: "1", name: "Range rifle" }]);
  assert.equal(loadProfiles().profiles[0].name, "Range rifle");
  clearSessionMemory();
  assert.equal(loadProfiles().profiles.length, 0);
});

test("corrupt profile is rejected", () => {
  assert.equal(profileIsValid({ id: "1", name: "bad", caliber: "x" }), false);
  assert.equal(profileIsValid({
    id: "1", name: "ok", caliber: 0.308, weight: 168, bc: 0.475, mv: 2700, dragModel: "G1", sightHeight: 1.5, zeroRange: 100,
  }), true);
});

test("display rounding does not change the engine result", () => {
  const a = calculateTrajectory(CASE_308);
  const shown = formatDrop(a.result.rows.at(-1).dropM, "in");
  const b = calculateTrajectory(CASE_308);
  assert.equal(a.result.rows.at(-1).dropM, b.result.rows.at(-1).dropM);
  assert.match(shown, /^\d+\.\d$/);
});

test("exports contain provenance, table, and estimate statements", () => {
  const outcome = calculateTrajectory(CASE_308);
  const result = {
    ...outcome.result,
    timestamp: "2026-12-19T20:00:00.000Z",
    displayUnits: { distanceUnit: "yd", dropUnit: "in", velocityUnit: "fps", energyUnit: "ftlbf" },
    weather: { source: "standard" },
  };
  const rows = result.rows.map((row) => ({
    range: (row.rangeM / 0.9144).toFixed(1),
    drop: (row.dropM / 0.0254).toFixed(1),
    elevation: row.elevation.toFixed(1),
    elevationClicks: String(Math.round(row.elevation / 0.25)),
    windHold: "",
    windClicks: "",
    velocity: (row.velocityMps / 0.3048).toFixed(0),
    energy: "1",
    timeS: row.timeS.toFixed(3),
    isZeroRow: row.isZeroRow,
  }));
  const csv = buildCsv(result, rows, { omitCoordinates: true });
  const pdf = buildPdf(result, rows, {});
  const xlsx = buildXlsx(result, rows, { omitLocation: true });
  for (const text of [csv, pdf]) {
    assert.match(text, /1\.2\.0/);
    assert.match(text, /Spin drift and Coriolis are not included/);
    assert.match(text, /calculated estimates/);
    assert.match(text, /2026-12-19T20:00:00.000Z/);
  }
  assert.ok(xlsx.length > 100);
  assert.equal(csv.includes("weather_coordinates,"), true);
  assert.match(csv, /elev_clicks/);
  assert.match(pdf, /ElevClicks/);
});

test("empty manual humidity defaults to 50 percent", () => {
  assert.equal(resolvedHumidityPercent("manual", ""), 50);
  assert.equal(resolvedHumidityPercent("manual", "50"), 50);
  assert.equal(resolvedHumidityPercent("icao", ""), 0);
});

test("unit presets convert existing values instead of overwriting them", () => {
  assert.equal(presetOverwrites("metric").size, 0);
  assert.equal(presetOverwrites("us").size, 0);
  assert.equal(presetOverwrites("mixed").size, 0);
});

test("profile load converts stored units into the current units", () => {
  const converted = convertProfileToUnits({
    caliber: "7.8232",
    weight: "11.3398",
    mv: "792.48",
    sightHeight: "3.81",
    zeroHeight: "0",
    zeroRange: "91.44",
    units: { distanceUnit: "m", sightUnit: "cm", caliberUnit: "mm", weightUnit: "g", velocityUnit: "mps" },
  }, { distanceUnit: "yd", sightUnit: "in", caliberUnit: "in", weightUnit: "gr", velocityUnit: "fps" });
  assert.equal(converted.ok, true);
  assert.ok(Math.abs(Number(converted.profile.caliber) - 0.308) < 0.001);
  assert.ok(Math.abs(Number(converted.profile.weight) - 175) < 0.05);
  assert.ok(Math.abs(Number(converted.profile.mv) - 2600) < 1);
  assert.ok(Math.abs(Number(converted.profile.sightHeight) - 1.5) < 0.01);
  assert.ok(Math.abs(Number(converted.profile.zeroRange) - 100) < 0.01);
  assert.equal(converted.profile.bcReference, "icao");
  assert.equal(profileBcReference({ bcReference: "asm" }), "asm");
});

test("profile without units is refused", () => {
  const converted = convertProfileToUnits({ caliber: "0.308" }, { distanceUnit: "yd", sightUnit: "in", caliberUnit: "in", weightUnit: "gr", velocityUnit: "fps" });
  assert.equal(converted.ok, false);
});

test("csv formula prefixes and html escaping", () => {
  const outcome = calculateTrajectory(CASE_308);
  const result = {
    ...outcome.result,
    timestamp: "2026-12-19T20:00:00.000Z",
    displayUnits: { distanceUnit: "yd", dropUnit: "in", velocityUnit: "fps", energyUnit: "ftlbf" },
    weather: { source: "standard" },
    provenance: {
      ...outcome.result.provenance,
      resolvedInputs: { ...outcome.result.provenance.resolvedInputs, rifleName: "=HYPERLINK(\"http://example.com\",\"x\")" },
    },
  };
  const csv = buildCsv(result, [], {});
  assert.match(csv, /rifle,"'=HYPERLINK/);
  assert.equal(escapeHtml("<img src=x>"), "&lt;img src=x&gt;");
  const pdf = buildPdf({
    ...result,
    provenance: {
      ...result.provenance,
      resolvedInputs: { ...result.provenance.resolvedInputs, ammunitionName: "Test round with a very long ammunition name that should wrap instead of being cut off mid statement" },
    },
  }, [], {});
  assert.match(pdf, /user's judgment/);
  assert.equal(pdf.includes("Ñandú"), false);
  assert.equal(pdfSafe("Ñandú – テスト"), "Nandu - ???");
  assert.equal(formatRange(91.44, "yd", { step: 25 }), "100");
  assert.equal(formatRange(91.44 * 1.5, "yd", { step: 12.5 }), "150.0");
  assert.equal(isCalculationInput("zeroRange"), true);
  assert.equal(isCalculationInput("omitCoordinates"), false);
  assert.equal(isCalculationInput("profileName"), false);
  assert.equal(isCalculationInput("clickValue"), false);
  assert.equal(isCalculationInput("twistUnit"), true);
});
