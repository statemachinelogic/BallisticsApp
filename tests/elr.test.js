import test from "node:test";
import assert from "node:assert/strict";
import { calculateTrajectory, millerStability } from "../engine/index.js";
import { CASE_308 } from "./helpers.js";

const yd = 0.9144;
const inch = 0.0254;

const ELR_LOAD = {
  ...CASE_308,
  maxRangeM: 1000 * yd,
  stepM: 100 * yd,
  bulletLengthM: 1.24 * inch,
  twistInPerTurn: 10,
  twistDirection: "right",
};

function rowAt(result, rangeYd) {
  return result.rows.find((row) => Math.abs(row.rangeM / yd - rangeYd) < 1e-6);
}

test("default trajectory matches ELR flags left off", () => {
  const base = calculateTrajectory(CASE_308);
  const flagged = calculateTrajectory({
    ...CASE_308,
    spinDriftEnabled: false,
    coriolisEnabled: false,
  });
  assert.equal(base.ok && flagged.ok, true);
  assert.deepEqual(base.result.rows, flagged.result.rows);
  assert.match(base.result.omissionStatement, /Spin drift and Coriolis are not included/);
  assert.equal(rowAt(base.result, 500).lateralM, 0);
});

test("right-hand twist drifts right and left-hand twist drifts left", () => {
  const right = calculateTrajectory({ ...ELR_LOAD, spinDriftEnabled: true, twistDirection: "right" });
  const left = calculateTrajectory({ ...ELR_LOAD, spinDriftEnabled: true, twistDirection: "left" });
  assert.equal(right.ok && left.ok, true, right.error || left.error);
  const r = rowAt(right.result, 1000);
  const l = rowAt(left.result, 1000);
  assert.ok(r.lateralM > 0.02, `RH drift ${r.lateralM} m should be right`);
  assert.ok(l.lateralM < -0.02, `LH drift ${l.lateralM} m should be left`);
  assert.ok(Math.abs(r.lateralM + l.lateralM) < 1e-9);
  assert.ok(r.lateralM / inch > 2 && r.lateralM / inch < 25);
  assert.match(right.result.omissionStatement, /Spin drift is included/);
});

test("Miller Sg is stable for a typical .308 175 gr 1:10 load", () => {
  const miller = millerStability({
    massKg: 175 * 0.00006479891,
    diameterM: 0.308 * inch,
    lengthM: 1.24 * inch,
    twistInPerTurn: 10,
    muzzleVelocityMps: 2600 * 0.3048,
  });
  assert.equal(miller.ok, true);
  assert.ok(miller.sg > 1.3 && miller.sg < 3.5, `Sg ${miller.sg}`);
});

test("Northern Hemisphere Coriolis drifts right", () => {
  const out = calculateTrajectory({
    ...ELR_LOAD,
    coriolisEnabled: true,
    latitudeDeg: 45,
    azimuthDeg: 0,
  });
  assert.equal(out.ok, true, out.error);
  const row = rowAt(out.result, 1000);
  assert.ok(row.lateralM > 0.005, `NH Coriolis lateral ${row.lateralM} m should be right`);
  assert.match(out.result.omissionStatement, /Coriolis is included/);
});

test("firing east shoots higher than firing west", () => {
  const east = calculateTrajectory({
    ...ELR_LOAD,
    coriolisEnabled: true,
    latitudeDeg: 45,
    azimuthDeg: 90,
  });
  const west = calculateTrajectory({
    ...ELR_LOAD,
    coriolisEnabled: true,
    latitudeDeg: 45,
    azimuthDeg: 270,
  });
  assert.equal(east.ok && west.ok, true, east.error || west.error);
  const eastDrop = rowAt(east.result, 1000).dropM;
  const westDrop = rowAt(west.result, 1000).dropM;
  assert.ok(eastDrop < westDrop, `east drop ${eastDrop} should be less than west drop ${westDrop}`);
});

test("Coriolis without latitude is refused", () => {
  const out = calculateTrajectory({ ...ELR_LOAD, coriolisEnabled: true, azimuthDeg: 90 });
  assert.equal(out.ok, false);
  assert.match(out.error, /latitude/);
});
