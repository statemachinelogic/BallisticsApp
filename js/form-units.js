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

export function convertLength(value, fromUnit, toUnit) {
  return fromMeters(toMeters(value, fromUnit), toUnit);
}

export function convertSpeed(value, fromUnit, toUnit) {
  return fromMps(toMps(value, fromUnit), toUnit);
}

export function convertWeight(value, fromUnit, toUnit) {
  const kg = toKg(value, fromUnit);
  return toUnit === "g" ? kg * 1000 : kg / 0.00006479891;
}

export function convertTemperature(value, fromUnit, toUnit) {
  return fromKelvin(toKelvin(value, fromUnit), toUnit);
}

export function convertPressure(value, fromUnit, toUnit) {
  return fromPascal(toPascal(value, fromUnit), toUnit);
}

export function formatConverted(value) {
  return String(Number(value.toPrecision(8)));
}

export function presetOverwrites(_preset) {
  // Presets change units only. Existing numeric values are converted, not replaced.
  return new Set();
}

export const NON_CALCULATION_INPUT_IDS = new Set([
  "omitCoordinates",
  "omitLocation",
  "profileName",
  "profileSelect",
  "placeQuery",
  "latitude",
  "longitude",
  "windClock",
  "loadPreset",
  "clickValue",
  "truingRange",
  "truingDrop",
  "truingDropUnit",
  "truingSolveFor",
  "compareSource",
]);

export function isCalculationInput(id) {
  return Boolean(id) && !NON_CALCULATION_INPUT_IDS.has(id);
}

export function resolvedHumidityPercent(atmosphereMode, humidity) {
  if (atmosphereMode === "icao") return 0;
  if (humidity === "" || humidity == null) return 50;
  return Number(humidity);
}
