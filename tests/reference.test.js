import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { calculateTrajectory } from "../engine/index.js";
import { CASE_308, rowAtYards } from "./helpers.js";

const fixture = JSON.parse(fs.readFileSync(new URL("./fixtures/pbc-reference.json", import.meta.url)));

function check(name, extra, tol) {
  const outcome = calculateTrajectory({ ...CASE_308, ...extra });
  assert.equal(outcome.ok, true, outcome.error);
  for (const ref of fixture.cases[name].rows) {
    const row = rowAtYards(outcome.result, ref.rangeYd);
    assert.ok(row, `missing row ${ref.rangeYd}`);
    assert.ok(Math.abs(row.dropM / 0.0254 - ref.dropIn) <= tol.dropIn, `${name} drop at ${ref.rangeYd}`);
    assert.ok(Math.abs(row.velocityMps / 0.3048 - ref.velocityFps) <= tol.velFps, `${name} velocity at ${ref.rangeYd}`);
    assert.ok(Math.abs(row.timeS - ref.timeS) <= tol.timeS, `${name} time at ${ref.rangeYd}`);
    if (tol.windIn != null) {
      assert.ok(Math.abs(Math.abs(row.lateralM / 0.0254) - Math.abs(ref.windageIn)) <= tol.windIn, `${name} windage at ${ref.rangeYd}`);
    }
  }
}

test("G1 level reference", () => check("g1-level", {}, { dropIn: 0.05, velFps: 0.5, timeS: 0.002 }));
test("G7 level reference", () => check("g7-level", { dragModel: "G7", ballisticCoefficient: 0.223 }, { dropIn: 0.05, velFps: 0.5, timeS: 0.002 }));
test("crosswind reference", () => check("crosswind-from-right", { windSpeedMps: 4.4704, windDirectionDeg: 90 }, { dropIn: 0.05, velFps: 0.5, timeS: 0.002, windIn: 0.05 }));
test("headwind reference", () => check("headwind", { windSpeedMps: 4.4704, windDirectionDeg: 0 }, { dropIn: 0.05, velFps: 0.5, timeS: 0.002 }));
test("inclined reference matches py-ballisticcalc level-zero look-angle fire", () => {
  const fixture = JSON.parse(fs.readFileSync(new URL("./fixtures/pbc-inclined-1.1.0.json", import.meta.url)));
  const outcome = calculateTrajectory({ ...CASE_308, shootingAngleDeg: 30, maxRangeM: 500 * 0.9144, stepM: 100 * 0.9144 });
  assert.equal(outcome.ok, true, outcome.error);
  for (const ref of fixture.rows) {
    const row = rowAtYards(outcome.result, ref.rangeYd);
    assert.ok(row, `missing row ${ref.rangeYd}`);
    assert.ok(Math.abs(row.dropM / 0.0254 - ref.dropIn) <= 0.10, `inclined drop at ${ref.rangeYd}: ${row.dropM / 0.0254} vs ${ref.dropIn}`);
    assert.ok(Math.abs(row.velocityMps / 0.3048 - ref.velocityFps) <= 0.5, `inclined velocity at ${ref.rangeYd}`);
    assert.ok(Math.abs(row.timeS - ref.timeS) <= 0.002, `inclined time at ${ref.rangeYd}`);
  }
});
test("nonstandard atmosphere reference", () => check("nonstandard-atmo", {
  atmosphereMode: "manual",
  temperatureK: 303.15,
  humidityPercent: 40,
  pressurePa: 90000,
  pressureType: "station",
}, { dropIn: 0.10, velFps: 2.0, timeS: 0.002 }));
