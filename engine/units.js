import { FOOT_M, GRAIN_KG, INCH_M, YARD_M } from "./constants.js";

export function toMeters(value, unit) {
  switch (unit) {
    case "m":
    case "metres":
    case "meters":
      return value;
    case "yd":
    case "yards":
      return value * YARD_M;
    case "ft":
    case "feet":
      return value * FOOT_M;
    case "in":
    case "inches":
      return value * INCH_M;
    case "cm":
      return value * 0.01;
    case "mm":
      return value * 0.001;
    default:
      throw new Error(`Unknown length unit: ${unit}`);
  }
}

export function fromMeters(meters, unit) {
  switch (unit) {
    case "m":
    case "metres":
    case "meters":
      return meters;
    case "yd":
    case "yards":
      return meters / YARD_M;
    case "ft":
    case "feet":
      return meters / FOOT_M;
    case "in":
    case "inches":
      return meters / INCH_M;
    case "cm":
      return meters / 0.01;
    case "mm":
      return meters / 0.001;
    default:
      throw new Error(`Unknown length unit: ${unit}`);
  }
}

export function toMps(value, unit) {
  switch (unit) {
    case "mps":
    case "m/s":
      return value;
    case "fps":
    case "ft/s":
      return value * FOOT_M;
    case "mph":
      return value * 0.44704;
    case "kmh":
    case "km/h":
      return value / 3.6;
    case "knots":
      return value * 0.514444;
    default:
      throw new Error(`Unknown speed unit: ${unit}`);
  }
}

export function fromMps(mps, unit) {
  switch (unit) {
    case "mps":
    case "m/s":
      return mps;
    case "fps":
    case "ft/s":
      return mps / FOOT_M;
    case "mph":
      return mps / 0.44704;
    case "kmh":
    case "km/h":
      return mps * 3.6;
    case "knots":
      return mps / 0.514444;
    default:
      throw new Error(`Unknown speed unit: ${unit}`);
  }
}

export function toKg(value, unit) {
  switch (unit) {
    case "kg":
      return value;
    case "g":
    case "grams":
      return value / 1000;
    case "gr":
    case "grains":
      return value * GRAIN_KG;
    default:
      throw new Error(`Unknown mass unit: ${unit}`);
  }
}

export function toKelvin(value, unit) {
  switch (unit) {
    case "K":
      return value;
    case "C":
      return value + 273.15;
    case "F":
      return (value - 32) * (5 / 9) + 273.15;
    default:
      throw new Error(`Unknown temperature unit: ${unit}`);
  }
}

export function fromKelvin(kelvin, unit) {
  switch (unit) {
    case "K":
      return kelvin;
    case "C":
      return kelvin - 273.15;
    case "F":
      return (kelvin - 273.15) * (9 / 5) + 32;
    default:
      throw new Error(`Unknown temperature unit: ${unit}`);
  }
}

export function toPascal(value, unit) {
  switch (unit) {
    case "Pa":
      return value;
    case "hPa":
      return value * 100;
    case "inHg":
      return value * 3386.389;
    case "psi":
      return value * 6894.757;
    default:
      throw new Error(`Unknown pressure unit: ${unit}`);
  }
}

export function fromPascal(pa, unit) {
  switch (unit) {
    case "Pa":
      return pa;
    case "hPa":
      return pa / 100;
    case "inHg":
      return pa / 3386.389;
    case "psi":
      return pa / 6894.757;
    default:
      throw new Error(`Unknown pressure unit: ${unit}`);
  }
}

export function joulesToFtLbf(joules) {
  return joules / 1.3558179483314004;
}

export function radiansToMoa(radians) {
  return (radians * 180) / Math.PI * 60;
}

export function radiansToMil(radians) {
  return radians * 1000;
}

export function dropToMoa(dropM, rangeM) {
  if (rangeM === 0) return 0;
  return radiansToMoa(Math.atan(dropM / rangeM));
}

export function dropToMil(dropM, rangeM) {
  if (rangeM === 0) return 0;
  return radiansToMil(Math.atan(dropM / rangeM));
}

export function milToDropM(mil, rangeM) {
  if (rangeM === 0) return 0;
  return Math.tan(mil / 1000) * rangeM;
}

export function sectionalDensityLbPerIn2(massKg, diameterM) {
  const massLb = massKg / 0.45359237;
  const diameterIn = diameterM / INCH_M;
  return massLb / (diameterIn * diameterIn);
}
