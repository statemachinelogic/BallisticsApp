import test from "node:test";
import assert from "node:assert/strict";
import { calculateTrajectory, estimatedRowCount } from "../engine/index.js";

const yd = 0.9144;
const inch = 0.0254;
const gr = 0.00006479891;
const fps = 0.3048;
const mph = 0.44704;

function rowAt(result, rangeM) {
  return result.rows.find((row) => Math.abs(row.rangeM - rangeM) < 1e-6);
}

function imperial(overrides) {
  return {
    zeroRangeM: 100 * yd,
    sightHeightM: 1.5 * inch,
    zeroHeightM: 0,
    bulletDiameterM: 0.308 * inch,
    bulletMassKg: 175 * gr,
    dragModel: "G1",
    ballisticCoefficient: 0.505,
    muzzleVelocityMps: 2600 * fps,
    maxRangeM: 1000 * yd,
    stepM: 100 * yd,
    distanceBasis: "los",
    shootingAngleDeg: 0,
    angularUnit: "MOA",
    atmosphereMode: "icao",
    windSpeedMps: 10 * mph,
    windDirectionDeg: 90,
    ...overrides,
  };
}

function assertDrop(result, rangeYd, expectedIn, tolIn, label) {
  const row = rowAt(result, rangeYd * yd);
  assert.ok(row, `${label} missing ${rangeYd} yd`);
  const dropIn = row.dropM / inch;
  assert.ok(Math.abs(dropIn - expectedIn) <= tolIn, `${label} drop ${dropIn.toFixed(2)} vs ${expectedIn} ± ${tolIn}`);
  return row;
}

// Named independent solvers are the Round 2 live audit values.
// ICAO / G1-G7 cases use ShootersCalculator.com, which matched this engine most closely.
// Custom atmosphere cases use ZimaBallistics, the audit solver that accepted station pressure and humidity.

test("S1 .308 G1 ICAO vs ShootersCalculator.com", () => {
  const out = calculateTrajectory(imperial());
  assert.equal(out.ok, true, out.error);
  assertDrop(out.result, 500, 63.34, 0.05, "S1");
  const row = assertDrop(out.result, 1000, 411.99, 0.05, "S1");
  assert.ok(Math.abs(Math.abs(row.lateralM / inch) - 100.93) <= 0.10);
  assert.ok(Math.abs(row.velocityMps / fps - 1204) <= 1);
});

test("S2 .308 G7 ICAO vs ShootersCalculator.com", () => {
  const out = calculateTrajectory(imperial({ dragModel: "G7", ballisticCoefficient: 0.243 }));
  assert.equal(out.ok, true, out.error);
  assertDrop(out.result, 1000, 432.02, 0.08, "S2");
});

test("S3 .22 LR subsonic vs ShootersCalculator.com", () => {
  const out = calculateTrajectory(imperial({
    zeroRangeM: 50 * yd,
    bulletDiameterM: 0.223 * inch,
    bulletMassKg: 40 * gr,
    ballisticCoefficient: 0.125,
    muzzleVelocityMps: 1070 * fps,
    maxRangeM: 300 * yd,
    stepM: 50 * yd,
  }));
  assert.equal(out.ok, true, out.error);
  assertDrop(out.result, 300, 157.11, 0.08, "S3");
});

test("S4 .300 BLK subsonic vs ShootersCalculator.com", () => {
  const out = calculateTrajectory(imperial({
    sightHeightM: 2.5 * inch,
    bulletMassKg: 220 * gr,
    ballisticCoefficient: 0.608,
    muzzleVelocityMps: 1050 * fps,
    maxRangeM: 300 * yd,
    stepM: 50 * yd,
  }));
  assert.equal(out.ok, true, out.error);
  assertDrop(out.result, 300, 99.42, 0.05, "S4");
});

test("S5 .223 Rem 45 degree wind vs BallisticCalculator.com", () => {
  const out = calculateTrajectory(imperial({
    zeroRangeM: 200 * yd,
    sightHeightM: 2.5 * inch,
    bulletDiameterM: 0.224 * inch,
    bulletMassKg: 77 * gr,
    ballisticCoefficient: 0.372,
    muzzleVelocityMps: 2750 * fps,
    maxRangeM: 800 * yd,
    windSpeedMps: 15 * mph,
    windDirectionDeg: 45,
  }));
  assert.equal(out.ok, true, out.error);
  // BallisticCalculator.com uses the same 0° = headwind convention as this engine.
  assertDrop(out.result, 800, 224.13, 0.10, "S5");
});

test("S6 6.5 Creedmoor G7 vs ShootersCalculator.com", () => {
  const out = calculateTrajectory(imperial({
    bulletDiameterM: 0.264 * inch,
    bulletMassKg: 140 * gr,
    dragModel: "G7",
    ballisticCoefficient: 0.326,
    muzzleVelocityMps: 2710 * fps,
    windSpeedMps: 20 * mph,
  }));
  assert.equal(out.ok, true, out.error);
  assertDrop(out.result, 1000, 319.45, 0.05, "S6");
});

test("S7 .338 Lapua ELR vs ShootersCalculator.com", () => {
  const out = calculateTrajectory(imperial({
    zeroRangeM: 300 * yd,
    sightHeightM: 2.0 * inch,
    bulletDiameterM: 0.338 * inch,
    bulletMassKg: 300 * gr,
    dragModel: "G7",
    ballisticCoefficient: 0.422,
    muzzleVelocityMps: 2750 * fps,
    maxRangeM: 1500 * yd,
  }));
  assert.equal(out.ok, true, out.error);
  assertDrop(out.result, 1500, 722.86, 0.10, "S7");
});

test("S8 hot humid high altitude vs ZimaBallistics", () => {
  const out = calculateTrajectory(imperial({
    bulletDiameterM: 0.264 * inch,
    bulletMassKg: 140 * gr,
    dragModel: "G7",
    ballisticCoefficient: 0.326,
    muzzleVelocityMps: 2710 * fps,
    atmosphereMode: "manual",
    temperatureK: ((95 - 32) * 5) / 9 + 273.15,
    humidityPercent: 80,
    pressurePa: 23.98 * 3386.389,
    pressureType: "station",
    altitudeM: 6000 * 0.3048,
  }));
  assert.equal(out.ok, true, out.error);
  assertDrop(out.result, 1000, 280.00, 0.05, "S8");
});

test("S9 freezing dense air vs ShootersCalculator.com", () => {
  const out = calculateTrajectory(imperial({
    atmosphereMode: "manual",
    temperatureK: ((-10 - 32) * 5) / 9 + 273.15,
    humidityPercent: 20,
    pressurePa: 30.50 * 3386.389,
    pressureType: "station",
    altitudeM: 0,
  }));
  assert.equal(out.ok, true, out.error);
  assertDrop(out.result, 1000, 460.36, 0.05, "S9");
});

test("S10 +30 degree uphill vs Berger Bullets", () => {
  const out = calculateTrajectory(imperial({ maxRangeM: 800 * yd, shootingAngleDeg: 30 }));
  assert.equal(out.ok, true, out.error);
  const row = rowAt(out.result, 800 * yd);
  const dropIn = row.dropM / inch;
  const vel = row.velocityMps / fps;
  assert.ok(Math.abs(dropIn - 188.49) <= 0.20, `S10 drop ${dropIn.toFixed(2)} vs Berger 188.49`);
  assert.ok(Math.abs(vel - 1406) <= 3, `S10 velocity ${vel.toFixed(1)} vs Berger 1406`);
});

test("S11 -20 degree downhill vs ZimaBallistics", () => {
  const out = calculateTrajectory(imperial({
    sightHeightM: 1.75 * inch,
    bulletMassKg: 190 * gr,
    dragModel: "G7",
    ballisticCoefficient: 0.274,
    muzzleVelocityMps: 2900 * fps,
    maxRangeM: 800 * yd,
    shootingAngleDeg: -20,
  }));
  assert.equal(out.ok, true, out.error);
  const row = rowAt(out.result, 800 * yd);
  const dropIn = row.dropM / inch;
  const vel = row.velocityMps / fps;
  assert.ok(Math.abs(dropIn - 151.0) <= 0.15, `S11 drop ${dropIn.toFixed(2)} vs Zima 151.0`);
  assert.ok(Math.abs(vel - 1676) <= 3, `S11 velocity ${vel.toFixed(1)} vs Zima 1676`);
});

test("S12 full metric 6.5 CM vs ZimaBallistics", () => {
  const out = calculateTrajectory({
    zeroRangeM: 100,
    sightHeightM: 0.04,
    zeroHeightM: 0,
    bulletDiameterM: 0.0065,
    bulletMassKg: 0.00907,
    dragModel: "G7",
    ballisticCoefficient: 0.326,
    muzzleVelocityMps: 826,
    maxRangeM: 1000,
    stepM: 100,
    distanceBasis: "los",
    shootingAngleDeg: 0,
    angularUnit: "MIL",
    atmosphereMode: "manual",
    temperatureK: 288.15,
    humidityPercent: 50,
    pressurePa: 101325,
    pressureType: "station",
    altitudeM: 0,
    windSpeedMps: 5,
    windDirectionDeg: 90,
  });
  assert.equal(out.ok, true, out.error);
  const row = rowAt(out.result, 1000);
  assert.ok(Math.abs(row.dropM * 100 - 1025.8) <= 0.20, `S12 drop ${row.dropM * 100} cm`);
  assert.ok(Math.abs(Math.abs(row.lateralM) * 100 - 239.8) <= 0.20);
  assert.ok(Math.abs(row.velocityMps - 424.0) <= 0.3);
});

test("250-row grid with zero on a step is accepted", () => {
  assert.equal(estimatedRowCount(50, 100, 0.4), 250);
  const out = calculateTrajectory(imperial({
    zeroRangeM: 50,
    maxRangeM: 100,
    stepM: 0.4,
    windSpeedMps: 0,
  }));
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.rows.length, 250);
});
