export const ROUNDING_STATEMENT =
  "Display rounding: drop 0.1 in or 0.1 cm; come-up and wind hold 0.1 MOA or 0.1 milliradian; velocity 1 ft/s or 0.1 m/s; energy 1 ft·lbf or 1 J; time of flight 0.001 s. Rounding is display only and does not feed the next calculation.";

export function roundTo(value, digits) {
  if (!Number.isFinite(value)) return "";
  const f = 10 ** digits;
  return (Math.round(value * f) / f).toFixed(digits);
}

export function formatDrop(meters, unit) {
  const value = unit === "cm" ? meters / 0.01 : meters / 0.0254;
  return roundTo(value, 1);
}

export function formatRange(meters, unit, options = {}) {
  const value = unit === "m" ? meters : unit === "ft" ? meters / 0.3048 : meters / 0.9144;
  const step = Number(options.step);
  if (Number.isInteger(step) && Math.abs(value - Math.round(value)) < 1e-6) {
    return String(Math.round(value));
  }
  return roundTo(value, 1);
}

export function formatVelocity(mps, unit) {
  if (unit === "mps") return roundTo(mps, 1);
  return roundTo(mps / 0.3048, 0);
}

export function formatEnergy(joules, unit) {
  if (unit === "J") return roundTo(joules, 0);
  return roundTo(joules / 1.3558179483314004, 0);
}

export function formatAngle(value) {
  return roundTo(value, 1);
}

export function formatTof(seconds) {
  return roundTo(seconds, 3);
}

export function formatDensityAltitude(meters, distanceUnit) {
  if (distanceUnit === "m") return `${roundTo(meters, 0)} m`;
  return `${roundTo(meters / 0.3048, 0)} ft`;
}
