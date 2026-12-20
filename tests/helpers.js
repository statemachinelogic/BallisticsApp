export const CASE_308 = {
  zeroRangeM: 91.44,
  sightHeightM: 0.0381,
  zeroHeightM: 0,
  bulletDiameterM: 0.0078232,
  bulletMassKg: 168 * 0.00006479891,
  dragModel: "G1",
  ballisticCoefficient: 0.475,
  muzzleVelocityMps: 823,
  maxRangeM: 457.2,
  stepM: 91.44,
  distanceBasis: "los",
  shootingAngleDeg: 0,
  angularUnit: "MOA",
  atmosphereMode: "icao",
  windSpeedMps: 0,
};

export function rowAtYards(result, yards) {
  return result.rows.find((row) => Math.abs(row.rangeM / 0.9144 - yards) < 1e-6);
}
