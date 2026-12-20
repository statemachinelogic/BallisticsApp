import test from "node:test";
import assert from "node:assert/strict";
import { calculateTrajectory, interpolateCd, G1_CD, G7_CD, moistAirDensity, seaLevelToStationPressure } from "../engine/index.js";
import { CASE_308 } from "./helpers.js";

test("ICAO density and speed of sound are deterministic", () => {
  const a = moistAirDensity(288.15, 101325, 0);
  const b = moistAirDensity(288.15, 101325, 0);
  assert.equal(a.densityKgM3, b.densityKgM3);
  assert.ok(Math.abs(a.densityKgM3 - 1.22498) < 0.001);
  assert.ok(a.speedOfSoundMps > 340 && a.speedOfSoundMps < 341);
});

test("station pressure does not apply altitude twice", () => {
  const withAlt = calculateTrajectory({
    ...CASE_308,
    atmosphereMode: "manual",
    temperatureK: 288.15,
    humidityPercent: 0,
    pressurePa: 101325,
    pressureType: "station",
    altitudeM: 1500,
  });
  const noAlt = calculateTrajectory({
    ...CASE_308,
    atmosphereMode: "manual",
    temperatureK: 288.15,
    humidityPercent: 0,
    pressurePa: 101325,
    pressureType: "station",
    altitudeM: 0,
  });
  assert.equal(withAlt.ok, true);
  assert.equal(withAlt.result.atmosphere.densityKgM3, noAlt.result.atmosphere.densityKgM3);
  assert.equal(withAlt.result.atmosphere.conversionApplied, false);
});

test("sea-level pressure conversion is applied and named", () => {
  const converted = seaLevelToStationPressure(101325, 1500);
  assert.equal(converted.ok, true);
  const result = calculateTrajectory({
    ...CASE_308,
    atmosphereMode: "manual",
    temperatureK: 288.15,
    humidityPercent: 0,
    pressurePa: 101325,
    pressureType: "sea-level",
    altitudeM: 1500,
  });
  assert.equal(result.ok, true);
  assert.equal(result.result.atmosphere.conversionApplied, true);
  assert.ok(Math.abs(result.result.atmosphere.stationPressurePa - converted.stationPressurePa) < 1);
  assert.ok(result.result.atmosphere.stationPressurePa < 101325);
});

test("drag lookup matches stored rows and interpolates between neighbors", () => {
  assert.equal(interpolateCd(G1_CD, 0).cd, 0.2629);
  assert.equal(interpolateCd(G7_CD, 5).cd, 0.1618);
  const mid = interpolateCd(G1_CD, 0.025);
  assert.equal(mid.ok, true);
  assert.ok(mid.cd <= Math.max(0.2629, 0.2558) && mid.cd >= Math.min(0.2629, 0.2558));
  assert.equal(interpolateCd(G1_CD, 5.1).ok, false);
});

test("zero drop is within the recorded numerical tolerance", () => {
  const result = calculateTrajectory(CASE_308);
  assert.equal(result.ok, true);
  const zero = result.result.rows.find((row) => row.isZeroRow);
  assert.ok(zero);
  assert.ok(Math.abs(zero.dropM / 0.0254) <= 0.01);
  assert.equal(result.result.zero.confirmed, true);
});

test("range table inserts the zero row", () => {
  const result = calculateTrajectory({ ...CASE_308, zeroRangeM: 91.44, stepM: 45.72, maxRangeM: 182.88 });
  assert.equal(result.ok, true);
  assert.ok(result.result.rows.some((row) => row.isZeroRow));
});

test("failures return no table", () => {
  assert.equal(calculateTrajectory({ ...CASE_308, ballisticCoefficient: undefined }).ok, false);
  assert.equal(calculateTrajectory({ ...CASE_308, maxRangeM: 3000 }).ok, false);
  assert.equal(calculateTrajectory({ ...CASE_308, muzzleVelocityMps: 2000 }).ok, false);
  assert.equal(calculateTrajectory({ ...CASE_308, windSpeedMps: 5, windDirectionDeg: undefined }).ok, false);
  const failed = calculateTrajectory({ ...CASE_308, sightHeightM: 50 });
  assert.equal(failed.ok, false);
  assert.equal(failed.result, undefined);
});

test("provenance and omission statements are present", () => {
  const result = calculateTrajectory(CASE_308);
  assert.equal(result.result.engineVersion, "1.2.0");
  assert.equal(result.result.modelName, "3DOF point-mass");
  assert.match(result.result.omissionStatement, /Spin drift and Coriolis are not included/);
  assert.match(result.result.estimateStatement, /calculated estimates/);
  assert.equal(result.result.headwindIncluded, true);
});

test("repeat runs are identical", () => {
  const a = calculateTrajectory(CASE_308);
  const b = calculateTrajectory(CASE_308);
  assert.deepEqual(a.result.rows, b.result.rows);
});

test("tiny step returns an error instead of throwing", () => {
  const result = calculateTrajectory({ ...CASE_308, stepM: 1e-7 });
  assert.equal(result.ok, false);
  assert.equal(result.code, "row-cap");
});

test("near-duplicate max-range samples collapse to one row", () => {
  const result = calculateTrajectory({
    ...CASE_308,
    maxRangeM: 546.80665 * 0.9144,
    stepM: 27.340332 * 0.9144,
  });
  assert.equal(result.ok, true);
  const ranges = result.result.rows.map((row) => row.rangeM);
  const last = ranges.at(-1);
  const prev = ranges.at(-2);
  assert.ok(Math.abs(last - prev) > 1e-4);
});

test("inclined launchAngleMoa is the angle above the line of sight", () => {
  const level = calculateTrajectory(CASE_308);
  const inclined = calculateTrajectory({ ...CASE_308, shootingAngleDeg: 30 });
  assert.equal(level.ok && inclined.ok, true);
  assert.ok(Math.abs(level.result.zero.launchAngleMoa - inclined.result.zero.launchAngleMoa) < 1);
  assert.ok(inclined.result.zero.launchAngleMoa < 10);
});

test("unit-equivalent physical inputs match", () => {
  const yards = calculateTrajectory(CASE_308);
  const metres = calculateTrajectory({
    ...CASE_308,
    zeroRangeM: 100 * 0.9144,
    maxRangeM: 500 * 0.9144,
    stepM: 100 * 0.9144,
    sightHeightM: 1.5 * 0.0254,
  });
  assert.equal(yards.ok && metres.ok, true);
  const a = yards.result.rows.at(-1);
  const b = metres.result.rows.at(-1);
  assert.ok(Math.abs(a.dropM - b.dropM) < 1e-9);
  assert.ok(Math.abs(a.velocityMps - b.velocityMps) < 1e-9);
});
