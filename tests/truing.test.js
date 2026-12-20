import test from "node:test";
import assert from "node:assert/strict";
import { calculateTrajectory, trueBallisticCoefficient, trueLoad, trueMuzzleVelocity } from "../engine/index.js";

const yd = 0.9144;
const inch = 0.0254;
const fps = 0.3048;

const LOAD = {
  zeroRangeM: 100 * yd,
  sightHeightM: 1.5 * inch,
  zeroHeightM: 0,
  bulletDiameterM: 0.308 * inch,
  bulletMassKg: 175 * 0.00006479891,
  dragModel: "G1",
  ballisticCoefficient: 0.505,
  muzzleVelocityMps: 2600 * fps,
  maxRangeM: 1000 * yd,
  stepM: 100 * yd,
  distanceBasis: "los",
  shootingAngleDeg: 0,
  angularUnit: "MOA",
  atmosphereMode: "icao",
  windSpeedMps: 0,
};

function dropAt(input, rangeYd) {
  const out = calculateTrajectory({ ...input, maxRangeM: rangeYd * yd, stepM: 50 * yd });
  assert.equal(out.ok, true, out.error);
  const row = out.result.rows.find((sample) => Math.abs(sample.rangeM / yd - rangeYd) < 1e-6);
  assert.ok(row, `missing ${rangeYd} yd`);
  return row.dropM;
}

test("MV truing recovers a perturbed muzzle velocity from 900 yd drop", () => {
  const trueDrop = dropAt(LOAD, 900);
  const perturbed = { ...LOAD, muzzleVelocityMps: 2480 * fps };
  const solved = trueMuzzleVelocity(perturbed, 900 * yd, { value: trueDrop, unit: "m" });
  assert.equal(solved.ok, true, solved.error);
  assert.ok(Math.abs(solved.muzzleVelocityMps / fps - 2600) < 2, `recovered ${solved.muzzleVelocityMps / fps} ft/s`);
});

test("BC truing recovers a perturbed BC from 1000 yd drop", () => {
  const trueDrop = dropAt(LOAD, 1000);
  const perturbed = { ...LOAD, ballisticCoefficient: 0.42 };
  const solved = trueBallisticCoefficient(perturbed, 1000 * yd, { value: trueDrop / inch, unit: "in" });
  assert.equal(solved.ok, true, solved.error);
  assert.ok(Math.abs(solved.ballisticCoefficient - 0.505) < 0.004, `recovered BC ${solved.ballisticCoefficient}`);
});

test("angular observed drop trues muzzle velocity", () => {
  const out = calculateTrajectory(LOAD);
  const row = out.result.rows.find((sample) => Math.abs(sample.rangeM / yd - 800) < 1e-6);
  const perturbed = { ...LOAD, muzzleVelocityMps: 2500 * fps };
  const solved = trueLoad(perturbed, {
    solveFor: "mv",
    rangeM: 800 * yd,
    observedDrop: { value: row.elevation, unit: "MOA" },
  });
  assert.equal(solved.ok, true, solved.error);
  assert.ok(Math.abs(solved.muzzleVelocityMps / fps - 2600) < 3);
});

test("unreachable observed drop returns a clear error", () => {
  const solved = trueMuzzleVelocity(LOAD, 900 * yd, { value: 0.01, unit: "in" });
  assert.equal(solved.ok, false);
  assert.equal(solved.code, "unreachable");
  assert.match(solved.error, /physically reachable/);
  assert.match(solved.error, /in/);
  assert.equal(solved.error.includes(" m to "), false);
});

test("off-grid 875 yd truing at step 50 recovers 2600 ft/s", () => {
  const stepped = { ...LOAD, stepM: 50 * yd };
  const truth = calculateTrajectory({ ...stepped, extraSampleRangesM: [875 * yd] });
  assert.equal(truth.ok, true, truth.error);
  const row = truth.result.rows.find((sample) => Math.abs(sample.rangeM / yd - 875) < 1e-6);
  assert.ok(row, "engine should sample the exact 875 yd range");
  const dropIn = row.dropM / inch;
  const perturbed = { ...stepped, muzzleVelocityMps: 2480 * fps };
  const solved = trueMuzzleVelocity(perturbed, 875 * yd, { value: dropIn, unit: "in" });
  assert.equal(solved.ok, true, solved.error);
  assert.ok(Math.abs(solved.muzzleVelocityMps / fps - 2600) < 2, `recovered ${solved.muzzleVelocityMps / fps} ft/s from ${dropIn.toFixed(1)} in`);
});

test("angular truing matches table come-up with non-zero zero height", () => {
  const load = { ...LOAD, zeroHeightM: 1 * inch, maxRangeM: 800 * yd, stepM: 100 * yd };
  const out = calculateTrajectory(load);
  assert.equal(out.ok, true, out.error);
  const row = out.result.rows.find((sample) => Math.abs(sample.rangeM / yd - 800) < 1e-6);
  const perturbed = { ...load, muzzleVelocityMps: 2480 * fps };
  const solved = trueLoad(perturbed, {
    solveFor: "mv",
    rangeM: 800 * yd,
    observedDrop: { value: row.elevation, unit: "MOA" },
  });
  assert.equal(solved.ok, true, solved.error);
  assert.ok(Math.abs(solved.muzzleVelocityMps / fps - 2600) < 3, `recovered ${solved.muzzleVelocityMps / fps} ft/s`);
});
