import test from "node:test";
import assert from "node:assert/strict";
import {
  ASM_TO_ICAO_BC,
  calculateTrajectory,
  comeUpToDropM,
  dropToMil,
  dropToMoa,
  millerAtmosphereFactor,
  millerStability,
  radiansToMil,
  trueLoad,
} from "../engine/index.js";
import { convertLinearDrop, convertTwistRate } from "../js/form-units.js";
import { alignComparisonRows } from "../js/compare.js";
import { convertProfileToUnits, profileBcReference } from "../js/profiles.js";
import { CASE_308 } from "./helpers.js";

const yd = 0.9144;
const inch = 0.0254;
const fps = 0.3048;
const mph = 0.44704;
const gr = 0.00006479891;

const INCLINED_LOAD = {
  ...CASE_308,
  dragModel: "G7",
  ballisticCoefficient: 0.243,
  bulletMassKg: 175 * gr,
  muzzleVelocityMps: 2600 * fps,
  maxRangeM: 500 * yd,
  stepM: 100 * yd,
  windSpeedMps: 10 * mph,
  windDirectionDeg: 90,
};

function rowAt(result, rangeM) {
  return result.rows.find((row) => Math.abs(row.rangeM - rangeM) < 1e-6);
}

function inclinedCase(angleDeg, distanceBasis, angularUnit) {
  const slantM = 500 * yd;
  const rangeM = distanceBasis === "horizontal" ? slantM * Math.cos((angleDeg * Math.PI) / 180) : slantM;
  return {
    ...INCLINED_LOAD,
    shootingAngleDeg: angleDeg,
    distanceBasis,
    angularUnit,
    maxRangeM: rangeM,
    stepM: rangeM / 5,
    extraSampleRangesM: [rangeM],
  };
}

for (const angleDeg of [30, -30, 60]) {
  for (const angularUnit of ["MOA", "MIL"]) {
    test(`inclined ${angleDeg}° ${angularUnit} holds use line-of-sight range in both distance modes`, () => {
      const los = calculateTrajectory(inclinedCase(angleDeg, "los", angularUnit));
      const horiz = calculateTrajectory(inclinedCase(angleDeg, "horizontal", angularUnit));
      assert.equal(los.ok && horiz.ok, true, los.error || horiz.error);

      const losRow = los.result.rows.at(-1);
      const horizRow = horiz.result.rows.at(-1);
      const toAngle = angularUnit === "MIL" ? dropToMil : dropToMoa;

      assert.ok(Math.abs(losRow.holdRangeM - losRow.rangeM) < 1e-9);
      assert.ok(horizRow.holdRangeM > horizRow.rangeM * 1.05, `horizontal hold range ${horizRow.holdRangeM} should exceed horizontal range`);

      const expectedLosElev = toAngle(losRow.dropM, losRow.holdRangeM);
      const expectedHorizElev = toAngle(horizRow.dropM, horizRow.holdRangeM);
      const expectedLosWind = toAngle(-losRow.lateralM, losRow.holdRangeM);
      const expectedHorizWind = toAngle(-horizRow.lateralM, horizRow.holdRangeM);
      assert.ok(Math.abs(losRow.elevation - expectedLosElev) < 1e-12);
      assert.ok(Math.abs(horizRow.elevation - expectedHorizElev) < 1e-12);
      assert.ok(Math.abs(losRow.windHold - expectedLosWind) < 1e-12);
      assert.ok(Math.abs(horizRow.windHold - expectedHorizWind) < 1e-12);

      const inflatedElev = toAngle(horizRow.dropM, horizRow.rangeM);
      const inflatedWind = toAngle(-horizRow.lateralM, horizRow.rangeM);
      const scale = 1 / Math.cos((angleDeg * Math.PI) / 180);
      assert.ok(Math.abs(inflatedElev / horizRow.elevation - scale) < 0.02, `horizontal ${angularUnit} elevation should no longer inflate by 1/cos`);
      assert.ok(Math.abs(inflatedWind / horizRow.windHold - scale) < 0.03);

      assert.ok(Math.abs(losRow.dropM - horizRow.dropM) / inch < 1.5, `linear drop LOS ${losRow.dropM / inch} vs horiz ${horizRow.dropM / inch}`);
      assert.ok(Math.abs(losRow.elevation - horizRow.elevation) < (angularUnit === "MIL" ? 0.08 : 0.25));
      assert.ok(Math.abs(losRow.windHold - horizRow.windHold) < (angularUnit === "MIL" ? 0.05 : 0.15));
    });
  }
}

test("Load A/B comparison keeps inclined horizontal holds aligned with the engine rows", () => {
  const a = calculateTrajectory(inclinedCase(30, "horizontal", "MOA"));
  const b = calculateTrajectory({ ...inclinedCase(30, "horizontal", "MOA"), muzzleVelocityMps: 2500 * fps });
  assert.equal(a.ok && b.ok, true, a.error || b.error);
  const rows = alignComparisonRows(a.result, b.result);
  assert.ok(rows.length > 0);
  const last = rows.at(-1);
  assert.equal(last.elevationA, a.result.rows.at(-1).elevation);
  assert.equal(last.elevationB, b.result.rows.at(-1).elevation);
  assert.equal(last.windHoldA, a.result.rows.at(-1).windHold);
});

test("Miller ICAO defaults leave Sg unchanged and high-altitude cold air raises Sg", () => {
  const base = {
    massKg: 300 * gr,
    diameterM: 0.338 * inch,
    lengthM: 1.45 * inch,
    twistInPerTurn: 9.35,
    muzzleVelocityMps: 2750 * fps,
  };
  const omitted = millerStability(base);
  const icao = millerStability({ ...base, tempF: 59, stationPressureInHg: 29.92 });
  const highCold = millerStability({ ...base, tempF: 20, stationPressureInHg: 23.0 });
  assert.equal(omitted.ok && icao.ok && highCold.ok, true);
  assert.equal(omitted.atmosphereFactor, 1);
  assert.equal(icao.sg, omitted.sg);
  const expectedFactor = ((20 + 460) / 519) * (29.92 / 23.0);
  assert.ok(Math.abs(millerAtmosphereFactor(20, 23.0) - expectedFactor) < 1e-12);
  assert.ok(Math.abs(highCold.atmosphereFactor - expectedFactor) < 1e-12);
  assert.ok(highCold.sg > omitted.sg * 1.15, `high-cold Sg ${highCold.sg} vs ICAO ${omitted.sg}`);

  const icaoShot = calculateTrajectory({
    ...CASE_308,
    maxRangeM: 1500 * yd,
    stepM: 1500 * yd,
    bulletDiameterM: 0.338 * inch,
    bulletMassKg: 300 * gr,
    dragModel: "G7",
    ballisticCoefficient: 0.422,
    muzzleVelocityMps: 2750 * fps,
    spinDriftEnabled: true,
    twistInPerTurn: 9.35,
    bulletLengthM: 1.45 * inch,
  });
  const highShot = calculateTrajectory({
    ...CASE_308,
    maxRangeM: 1500 * yd,
    stepM: 1500 * yd,
    bulletDiameterM: 0.338 * inch,
    bulletMassKg: 300 * gr,
    dragModel: "G7",
    ballisticCoefficient: 0.422,
    muzzleVelocityMps: 2750 * fps,
    atmosphereMode: "manual",
    temperatureK: ((20 - 32) * 5) / 9 + 273.15,
    humidityPercent: 0,
    pressurePa: 23.0 * 3386.389,
    pressureType: "station",
    spinDriftEnabled: true,
    twistInPerTurn: 9.35,
    bulletLengthM: 1.45 * inch,
  });
  assert.equal(icaoShot.ok && highShot.ok, true, icaoShot.error || highShot.error);
  assert.equal(icaoShot.result.spinDrift.atmosphereFactor, 1);
  assert.ok(highShot.result.spinDrift.sg > icaoShot.result.spinDrift.sg);
  assert.ok(highShot.result.rows.at(-1).spinDriftM > icaoShot.result.rows.at(-1).spinDriftM);
});

test("BC reference defaults to ICAO and ASM / Metro rescales a Metro BC", () => {
  const omitted = calculateTrajectory(CASE_308);
  const icao = calculateTrajectory({ ...CASE_308, bcReference: "icao" });
  const asm = calculateTrajectory({ ...CASE_308, bcReference: "asm" });
  const icaoEquivalent = calculateTrajectory({
    ...CASE_308,
    ballisticCoefficient: CASE_308.ballisticCoefficient * ASM_TO_ICAO_BC,
  });
  assert.equal(omitted.ok && icao.ok && asm.ok && icaoEquivalent.ok, true);
  assert.equal(omitted.result.bcReference, "icao");
  assert.deepEqual(omitted.result.rows, icao.result.rows);
  assert.ok(Math.abs(asm.result.rows.at(-1).dropM - icaoEquivalent.result.rows.at(-1).dropM) < 1e-12);
  assert.ok(asm.result.rows.at(-1).dropM > icao.result.rows.at(-1).dropM);
  assert.equal(calculateTrajectory({ ...CASE_308, bcReference: "nrl" }).ok, false);
});

test("MIL conversions use exact atan/tan and round-trip through truing", () => {
  const dropM = 433.5 * inch;
  const rangeM = 1000 * yd;
  const mil = dropToMil(dropM, rangeM);
  const recovered = comeUpToDropM(mil, rangeM, "MIL");
  assert.ok(Math.abs(recovered - dropM) < 1e-12);
  assert.ok(Math.abs(mil - Math.atan(dropM / rangeM) * 1000) < 1e-15);
  assert.ok(Math.abs(mil - (dropM / rangeM) * 1000) > 1e-5);

  const load = {
    ...CASE_308,
    dragModel: "G7",
    ballisticCoefficient: 0.243,
    bulletMassKg: 175 * gr,
    muzzleVelocityMps: 2600 * fps,
    maxRangeM: 800 * yd,
    stepM: 100 * yd,
    angularUnit: "MIL",
  };
  const truth = calculateTrajectory(load);
  const row = rowAt(truth.result, 800 * yd);
  const solved = trueLoad({ ...load, muzzleVelocityMps: 2480 * fps }, {
    solveFor: "mv",
    rangeM: 800 * yd,
    observedDrop: { value: row.elevation, unit: "MIL" },
  });
  assert.equal(solved.ok, true, solved.error);
  assert.ok(Math.abs(solved.muzzleVelocityMps / fps - 2600) < 3, `recovered ${solved.muzzleVelocityMps / fps} ft/s`);
});

test("inclined horizontal MIL truing uses line-of-sight hold range", () => {
  const load = inclinedCase(30, "horizontal", "MIL");
  const truth = calculateTrajectory(load);
  assert.equal(truth.ok, true, truth.error);
  const row = truth.result.rows.at(-1);
  const solved = trueLoad({ ...load, muzzleVelocityMps: 2480 * fps }, {
    solveFor: "mv",
    rangeM: row.rangeM,
    observedDrop: { value: row.elevation, unit: "MIL" },
  });
  assert.equal(solved.ok, true, solved.error);
  assert.ok(Math.abs(solved.muzzleVelocityMps / fps - 2600) < 4, `recovered ${solved.muzzleVelocityMps / fps} ft/s`);
});

test("1000 yd equator east Coriolis zero confirms and the zero row both land at 0.0 in", () => {
  const out = calculateTrajectory({
    ...CASE_308,
    bulletMassKg: 175 * gr,
    dragModel: "G7",
    ballisticCoefficient: 0.243,
    muzzleVelocityMps: 2600 * fps,
    zeroRangeM: 1000 * yd,
    maxRangeM: 1000 * yd,
    stepM: 1000 * yd,
    coriolisEnabled: true,
    latitudeDeg: 0,
    azimuthDeg: 90,
  });
  assert.equal(out.ok, true, out.error);
  const zeroRow = out.result.rows.find((row) => row.isZeroRow);
  assert.ok(zeroRow, "missing 1000 yd zero row");
  assert.equal(out.result.zero.confirmed, true);
  assert.ok(Math.abs(out.result.zero.dropM / inch) < 0.05, `confirmed drop ${out.result.zero.dropM / inch} in`);
  assert.ok(Math.abs(zeroRow.dropM / inch) < 0.05, `zero-row drop ${zeroRow.dropM / inch} in`);
  assert.ok(Math.abs(zeroRow.elevation) < 0.05, `zero-row come-up ${zeroRow.elevation} MOA`);
});

test("zero-correction MIL uses the same true-milliradian definition as dropToMil", () => {
  const out = calculateTrajectory({ ...CASE_308, angularUnit: "MIL" });
  assert.equal(out.ok, true, out.error);
  const zeroCorrRad = out.result.zero.launchAngleRad;
  const kpiMil = radiansToMil(zeroCorrRad);
  const fromDrop = dropToMil(Math.tan(zeroCorrRad) * CASE_308.zeroRangeM, CASE_308.zeroRangeM);
  assert.ok(Math.abs(kpiMil - fromDrop) < 1e-12);
  assert.ok(Math.abs(kpiMil - zeroCorrRad * 1000) < 1e-15);
  const natoMil = zeroCorrRad * (6400 / (2 * Math.PI));
  assert.ok(Math.abs(kpiMil - natoMil) > 0.01, "zero correction should stay in true milliradians, not NATO 6400-mil");
});

test("saved profiles persist ASM / Metro and legacy profiles default to ICAO", () => {
  assert.equal(profileBcReference({ bcReference: "asm" }), "asm");
  assert.equal(profileBcReference({}), "icao");
  assert.equal(profileBcReference({ bcReference: "icao" }), "icao");

  const units = { distanceUnit: "yd", sightUnit: "in", caliberUnit: "in", weightUnit: "gr", velocityUnit: "fps" };
  const saved = convertProfileToUnits({
    caliber: "0.308",
    weight: "175",
    mv: "2600",
    sightHeight: "1.5",
    zeroHeight: "0",
    zeroRange: "100",
    bc: "0.243",
    dragModel: "G7",
    bcReference: "asm",
    units,
  }, units);
  const legacy = convertProfileToUnits({
    caliber: "0.308",
    weight: "175",
    mv: "2600",
    sightHeight: "1.5",
    zeroHeight: "0",
    zeroRange: "100",
    bc: "0.243",
    dragModel: "G7",
    units,
  }, units);
  assert.equal(saved.ok && legacy.ok, true);
  assert.equal(saved.profile.bcReference, "asm");
  assert.equal(legacy.profile.bcReference, "icao");

  const asm = calculateTrajectory({
    ...CASE_308,
    ballisticCoefficient: 0.243,
    dragModel: "G7",
    bcReference: saved.profile.bcReference,
  });
  const icao = calculateTrajectory({
    ...CASE_308,
    ballisticCoefficient: 0.243,
    dragModel: "G7",
    bcReference: "icao",
  });
  assert.equal(asm.ok && icao.ok, true);
  assert.equal(asm.result.bcReference, "asm");
  assert.ok(asm.result.rows.at(-1).dropM > icao.result.rows.at(-1).dropM);
});

test("UI helpers convert linear truing drop and twist rate", () => {
  assert.ok(Math.abs(convertLinearDrop(10, "in", "cm") - 25.4) < 1e-12);
  assert.ok(Math.abs(convertLinearDrop(25.4, "cm", "in") - 10) < 1e-12);
  assert.equal(convertTwistRate(10, "in", "mm"), 254);
  assert.equal(convertTwistRate(254, "mm", "in"), 10);
});

test("cross-unit invariance holds for inclined horizontal MIL shots", () => {
  const yards = calculateTrajectory(inclinedCase(-30, "horizontal", "MIL"));
  const metres = calculateTrajectory({
    ...inclinedCase(-30, "horizontal", "MIL"),
    zeroRangeM: 100 * yd,
    sightHeightM: 1.5 * inch,
    maxRangeM: 500 * yd * Math.cos((-30 * Math.PI) / 180),
    stepM: (500 * yd * Math.cos((-30 * Math.PI) / 180)) / 5,
  });
  assert.equal(yards.ok && metres.ok, true);
  const a = yards.result.rows.at(-1);
  const b = metres.result.rows.at(-1);
  assert.ok(Math.abs(a.dropM - b.dropM) < 1e-12);
  assert.ok(Math.abs(a.elevation - b.elevation) < 1e-12);
  assert.ok(Math.abs(a.windHold - b.windHold) < 1e-12);

  const metricSi = calculateTrajectory({
    ...CASE_308,
    zeroRangeM: 91.44,
    sightHeightM: 0.0381,
    maxRangeM: 457.2,
    stepM: 91.44,
    shootingAngleDeg: 30,
    distanceBasis: "horizontal",
    angularUnit: "MIL",
    windSpeedMps: 10 * mph,
    windDirectionDeg: 90,
  });
  const imperial = calculateTrajectory({
    ...CASE_308,
    shootingAngleDeg: 30,
    distanceBasis: "horizontal",
    angularUnit: "MIL",
    windSpeedMps: 10 * mph,
    windDirectionDeg: 90,
  });
  assert.equal(metricSi.ok && imperial.ok, true);
  assert.ok(Math.abs(metricSi.result.rows.at(-1).dropM - imperial.result.rows.at(-1).dropM) < 1e-9);
  assert.ok(Math.abs(metricSi.result.rows.at(-1).elevation - imperial.result.rows.at(-1).elevation) < 1e-9);
});
