import test from "node:test";
import assert from "node:assert/strict";
import { calculateTrajectory } from "../engine/index.js";
import {
  findFarZeroRange,
  formatRangeNumber,
  impactLabel,
  labelsOverlap,
  layoutImpactLabels,
  moaDiameterInches,
  selectImpactMarks,
  targetImpactSvg,
  targetPresetLabel,
  IDPA_SCORING,
  TARGET_PRESETS,
} from "../js/target-impact.js";
import fs from "node:fs";

function rowsFromResult(result, distanceUnit = "yd", dropUnit = "in") {
  return result.rows.map((row) => ({
    range: distanceUnit === "m" ? row.rangeM : distanceUnit === "ft" ? row.rangeM / 0.3048 : row.rangeM / 0.9144,
    drop: dropUnit === "cm" ? row.dropM / 0.01 : row.dropM / 0.0254,
    wind: dropUnit === "cm" ? row.lateralM / 0.01 : row.lateralM / 0.0254,
  }));
}

function load556(zeroYd, maxYd = 500, windMph = 0) {
  return calculateTrajectory({
    zeroRangeM: zeroYd * 0.9144,
    sightHeightM: 2.5 * 0.0254,
    zeroHeightM: 0,
    bulletDiameterM: 0.224 * 0.0254,
    bulletMassKg: 77 * 0.00006479891,
    dragModel: "G1",
    ballisticCoefficient: 0.372,
    muzzleVelocityMps: 2750 * 0.3048,
    maxRangeM: maxYd * 0.9144,
    stepM: 25 * 0.9144,
    distanceBasis: "los",
    shootingAngleDeg: 0,
    angularUnit: "MOA",
    atmosphereMode: "icao",
    windSpeedMps: windMph * 0.44704,
    windDirectionDeg: windMph ? 90 : 0,
  });
}

function load308(zeroYd = 100, maxYd = 500) {
  return calculateTrajectory({
    zeroRangeM: zeroYd * 0.9144,
    sightHeightM: 1.5 * 0.0254,
    zeroHeightM: 0,
    bulletDiameterM: 0.308 * 0.0254,
    bulletMassKg: 175 * 0.00006479891,
    dragModel: "G1",
    ballisticCoefficient: 0.505,
    muzzleVelocityMps: 2600 * 0.3048,
    maxRangeM: maxYd * 0.9144,
    stepM: 25 * 0.9144,
    distanceBasis: "los",
    shootingAngleDeg: 0,
    angularUnit: "MOA",
    atmosphereMode: "icao",
    windSpeedMps: 0,
  });
}

test("near/far zero pairing is detected for a 36 yard 5.56 zero", () => {
  const outcome = load556(36);
  assert.equal(outcome.ok, true);
  const rows = rowsFromResult(outcome.result);
  const far = findFarZeroRange([{ range: 0, drop: 2.5, wind: 0 }, ...rows], 36, "in");
  assert.ok(far > 250 && far < 400, `expected a far zero in the 250-400 yd band, got ${far}`);
  const selected = selectImpactMarks(rows, {
    zeroRange: 36,
    maxRange: 500,
    sightHeight: 2.5,
    distanceUnit: "yd",
    dropUnit: "in",
    targetId: "idpa",
  });
  const zero = selected.marks.find((mark) => mark.kind === "zero");
  assert.ok(zero);
  assert.equal(zero.range, 36);
  assert.ok(zero.farZeroRange > 250);
  assert.match(impactLabel(zero, "yd"), /36\/\d+(\.\d)? yd Zero/);
  assert.equal(selected.marks.some((mark) => Math.abs(mark.range - zero.farZeroRange) < 1), false);
});

test("100 yard zero does not invent a far-zero pair inside 500 yards", () => {
  const outcome = load308(100);
  assert.equal(outcome.ok, true);
  const rows = rowsFromResult(outcome.result);
  const selected = selectImpactMarks(rows, {
    zeroRange: 100,
    maxRange: 500,
    sightHeight: 1.5,
    distanceUnit: "yd",
    dropUnit: "in",
    targetId: "idpa",
  });
  const zero = selected.marks.find((mark) => mark.kind === "zero");
  assert.equal(zero.farZeroRange, null);
  assert.equal(impactLabel(zero, "yd"), "100 yd Zero");
});

test("distance selection keeps 6 to 8 on-target marks and prefers milestones", () => {
  const outcome = load556(36);
  const rows = rowsFromResult(outcome.result);
  const selected = selectImpactMarks(rows, {
    zeroRange: 36,
    maxRange: 500,
    sightHeight: 2.5,
    distanceUnit: "yd",
    dropUnit: "in",
    targetId: "idpa",
  });
  assert.ok(selected.marks.length >= 6 && selected.marks.length <= 8, `got ${selected.marks.length} marks`);
  assert.ok(selected.marks.some((mark) => mark.kind === "zero"));
  const ranges = selected.marks.map((mark) => mark.range);
  assert.ok(ranges.includes(50) || ranges.includes(100) || ranges.includes(200));
  assert.ok(ranges.includes(100), "preferred 100 yd milestone should be kept");
  assert.equal(ranges.includes(0), false);
  assert.ok(ranges.every((range) => range > 0));
  if (selected.offTarget) {
    assert.ok(selected.offTarget.range > 0);
    assert.equal(selected.marks.some((mark) => mark.range === selected.offTarget.range), false);
  }
});

test("metric selection uses metre milestones and centimetre drop", () => {
  const outcome = load308(100, 500);
  const rows = rowsFromResult(outcome.result, "m", "cm");
  const selected = selectImpactMarks(rows, {
    zeroRange: 91.44,
    maxRange: 457.2,
    sightHeight: 3.81,
    distanceUnit: "m",
    dropUnit: "cm",
    targetId: "uspsa",
  });
  assert.ok(selected.marks.length >= 4 && selected.marks.length <= 8);
  const labels = selected.marks.map((mark) => impactLabel(mark, "m"));
  assert.ok(labels.some((label) => label.includes(" m")));
  assert.equal(labels.some((label) => label.includes(" yd")), false);
});

test("on-target filtering drops impacts far below the silhouette", () => {
  const rows = [
    { range: 0, drop: 1.5, wind: 0 },
    { range: 100, drop: 0, wind: 0 },
    { range: 200, drop: 4, wind: 0 },
    { range: 300, drop: 12, wind: 0 },
    { range: 400, drop: 28, wind: 0 },
    { range: 500, drop: 80, wind: 0 },
  ];
  const selected = selectImpactMarks(rows, {
    zeroRange: 100,
    maxRange: 500,
    sightHeight: 1.5,
    distanceUnit: "yd",
    dropUnit: "in",
    targetId: "idpa",
  });
  assert.equal(selected.marks.some((mark) => mark.range === 500), false);
  assert.equal(selected.marks.some((mark) => mark.range === 400), false);
  assert.ok(selected.offTarget);
  assert.ok(selected.offTarget.range >= 300);
  assert.ok(selected.offTarget.drop > 12);
});

test("IDPA and USPSA SVGs render vital zones, zero, and escaped labels", () => {
  const rows = [
    { range: 25, drop: 0.6, wind: 0 },
    { range: 36, drop: 0, wind: 0 },
    { range: 50, drop: -0.5, wind: 0 },
    { range: 100, drop: -1.6, wind: 0 },
    { range: 200, drop: -1.8, wind: 0 },
    { range: 300, drop: -0.4, wind: 0 },
    { range: 325, drop: 0, wind: 0 },
    { range: 400, drop: 4.2, wind: 0 },
    { range: 500, drop: 12, wind: 0 },
  ];
  const idpa = targetImpactSvg(rows, {
    targetId: "idpa",
    zeroRange: 36,
    maxRange: 500,
    sightHeight: 2.5,
    distanceUnit: "yd",
    dropUnit: "in",
    groupMoa: 0,
  });
  assert.match(idpa, /class="target-impact-svg"/);
  assert.match(idpa, /-0/);
  assert.match(idpa, /-1/);
  assert.match(idpa, /-3/);
  assert.match(idpa, /36 yd Zero/);
  assert.match(idpa, /Zero/);
  assert.match(idpa, /role="group"/);
  assert.equal(/class="target-impact-svg"[^>]*role="img"/.test(idpa), false);
  assert.equal((idpa.match(/class="impact-mark" tabindex="0"/g) || []).length, 1);
  assert.ok((idpa.match(/class="impact-mark" tabindex="-1"/g) || []).length >= 5);
  assert.equal(idpa.includes(">0 yd<"), false);
  const uspsa = targetImpactSvg(rows, {
    targetId: "uspsa",
    zeroRange: 36,
    maxRange: 500,
    sightHeight: 2.5,
    distanceUnit: "yd<script>",
    dropUnit: "in",
  });
  assert.match(uspsa, />A</);
  assert.match(uspsa, />C</);
  assert.match(uspsa, />D</);
  assert.match(uspsa, /USPSA \(17\.72&quot; × 29\.53&quot;\)/);
  assert.equal(uspsa.includes("IPSC"), false);
  assert.equal(uspsa.includes("<script>"), false);
  assert.match(uspsa, /yd&lt;script&gt;/);
});

test("USPSA preset labels drop the IPSC claim and follow the active unit system", () => {
  assert.equal(targetPresetLabel("uspsa", "yd"), 'USPSA (17.72" × 29.53")');
  assert.equal(targetPresetLabel("uspsa", "m"), "USPSA (45 × 75 cm)");
  assert.equal(targetPresetLabel("idpa", "yd"), 'IDPA (17.38" × 30")');
  assert.equal(targetPresetLabel("idpa", "m"), "IDPA (44.1 × 76.2 cm)");
  assert.equal(targetPresetLabel("uspsa", "yd").includes("IPSC"), false);
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.equal(app.includes("IPSC"), false);
  assert.equal(html.includes("IPSC"), false);
});

test("metric range labels keep one decimal place for non-integer zeros", () => {
  assert.equal(formatRangeNumber(32.9184), "32.9");
  assert.equal(formatRangeNumber(229.5144), "229.5");
  assert.equal(formatRangeNumber(100), "100");
  assert.equal(formatRangeNumber(200), "200");
  assert.equal(impactLabel({ kind: "zero", range: 32.9184, farZeroRange: null }, "m"), "32.9 m Zero");
  assert.equal(impactLabel({ kind: "zero", range: 32.9184, farZeroRange: 229.5144 }, "m"), "32.9/229.5 m Zero");
  assert.equal(impactLabel({ kind: "zero", range: 36, farZeroRange: 251 }, "yd"), "36/251 yd Zero");
  assert.notEqual(impactLabel({ kind: "zero", range: 32.9184, farZeroRange: null }, "m"), "33 m Zero");
});

test("arrow-key tab switching focuses the newly selected visualization tab", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const keydown = app.slice(app.indexOf("function onResultCardKeydown"), app.indexOf("function bind"));
  assert.match(keydown, /rerenderVisualization\(selectedTabSelector\(\)\)/);
  assert.match(app, /function selectedTabSelector\(\)/);
  assert.match(app, /state\.vizTab === "target" \? "#tabTarget" : "#tabTrajectory"/);
});

test("radio-group click and arrow keys restore focus to the newly selected radio", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const click = app.slice(app.indexOf("function onResultCardClick"), app.indexOf("function onResultCardKeydown"));
  const keydown = app.slice(app.indexOf("function onResultCardKeydown"), app.indexOf("function calculate"));
  assert.match(app, /function radioSelector\(radio\)/);
  assert.match(click, /rerenderVisualization\(radioSelector\(preset\)\)/);
  assert.match(click, /rerenderVisualization\(radioSelector\(moa\)\)/);
  assert.match(click, /rerenderVisualization\(radioSelector\(wind\)\)/);
  assert.match(keydown, /"Home", "End"/);
  assert.match(keydown, /next\.click\(\)/);
  assert.match(keydown, /radioSelector\(next\)/);
  assert.match(keydown, /focused\.focus\(\)/);
});

test("official IDPA scoring silhouette uses 17.375 by 30 inch geometry", () => {
  assert.equal(IDPA_SCORING.widthIn, 17.375);
  assert.equal(IDPA_SCORING.heightIn, 30);
  assert.equal(IDPA_SCORING.headIn, 6);
  assert.equal(IDPA_SCORING.headZeroIn, 4);
  assert.equal(IDPA_SCORING.chestZeroIn, 8);
  assert.equal(IDPA_SCORING.minusOneWidthIn, 12);
  assert.equal(TARGET_PRESETS.idpa.widthIn, 17.375);
  assert.equal(TARGET_PRESETS.idpa.heightIn, 30);
  const svg = targetImpactSvg([
    { range: 36, drop: 0, wind: 0 },
    { range: 100, drop: -1.6, wind: 0 },
    { range: 200, drop: -1.8, wind: 0 },
  ], {
    targetId: "idpa",
    zeroRange: 36,
    maxRange: 200,
    sightHeight: 2.5,
    distanceUnit: "yd",
    dropUnit: "in",
  });
  assert.match(svg, /IDPA \(17\.38&quot; × 30&quot;\)/);
});

test("muzzle 0 yd and 0 m marks are omitted from the plotted downrange set", () => {
  const us = selectImpactMarks([
    { range: 25, drop: 0.6, wind: 0 },
    { range: 36, drop: 0, wind: 0 },
    { range: 50, drop: -0.5, wind: 0 },
    { range: 100, drop: -1.6, wind: 0 },
    { range: 200, drop: -1.8, wind: 0 },
    { range: 300, drop: 4.2, wind: 0 },
  ], {
    zeroRange: 36,
    maxRange: 500,
    sightHeight: 2.5,
    distanceUnit: "yd",
    dropUnit: "in",
    targetId: "idpa",
  });
  assert.equal(us.marks.some((mark) => mark.range === 0), false);
  const metric = selectImpactMarks([
    { range: 25, drop: 1.5, wind: 0 },
    { range: 32.9184, drop: 0, wind: 0 },
    { range: 50, drop: -1.2, wind: 0 },
    { range: 100, drop: -4, wind: 0 },
    { range: 200, drop: 8, wind: 0 },
  ], {
    zeroRange: 32.9184,
    maxRange: 400,
    sightHeight: 6.35,
    distanceUnit: "m",
    dropUnit: "cm",
    targetId: "idpa",
  });
  assert.equal(metric.marks.some((mark) => mark.range === 0), false);
  const svg = targetImpactSvg([
    { range: 25, drop: 1.5, wind: 0 },
    { range: 32.9184, drop: 0, wind: 0 },
    { range: 100, drop: -4, wind: 0 },
  ], {
    targetId: "idpa",
    zeroRange: 32.9184,
    maxRange: 400,
    sightHeight: 6.35,
    distanceUnit: "m",
    dropUnit: "cm",
  });
  assert.equal(svg.includes(">0 m<"), false);
  assert.match(svg, /32\.9 m Zero/);
});

test("SVG impact marks use a single roving Tab stop", () => {
  const svg = targetImpactSvg([
    { range: 25, drop: 0.6, wind: 0 },
    { range: 36, drop: 0, wind: 0 },
    { range: 50, drop: -0.5, wind: 0 },
    { range: 100, drop: -1.6, wind: 0 },
    { range: 200, drop: -1.8, wind: 0 },
    { range: 300, drop: 4.2, wind: 0 },
  ], {
    targetId: "idpa",
    zeroRange: 36,
    maxRange: 500,
    sightHeight: 2.5,
    distanceUnit: "yd",
    dropUnit: "in",
  });
  assert.equal((svg.match(/class="impact-mark" tabindex="0"/g) || []).length, 1);
  assert.ok((svg.match(/tabindex="-1"/g) || []).length >= 4);
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /function setActiveImpactMark/);
  assert.match(app, /ArrowDown/);
  assert.match(app, /querySelectorAll\("\.impact-mark"\)/);
});

test("comparison mode markup notes that Target impact plots Load A only", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /id="targetCompareNote"/);
  assert.match(app, /Target impact plots Load A only/);
  assert.match(app, /state\.loadA && state\.loadB/);
});

test("MOA rings scale with distance using the 1.0472 inch rule", () => {
  assert.equal(moaDiameterInches(1, 100, "yd"), 1.0472);
  assert.ok(Math.abs(moaDiameterInches(2, 200, "yd") - 4.1888) < 1e-9);
  const metric = moaDiameterInches(1, 91.44, "m");
  assert.ok(Math.abs(metric - 1.0472) < 1e-6);
  const svg = targetImpactSvg([
    { range: 100, drop: 0, wind: 0 },
    { range: 200, drop: 3, wind: 0 },
    { range: 300, drop: 8, wind: 0 },
  ], {
    targetId: "idpa",
    zeroRange: 100,
    maxRange: 300,
    sightHeight: 1.5,
    distanceUnit: "yd",
    dropUnit: "in",
    groupMoa: 1,
  });
  const rings = [...svg.matchAll(/class="moa-ring" data-range="([^"]+)"[^>]* r="([^"]+)"/g)];
  assert.ok(rings.length >= 2);
  const r100 = Number(rings.find((match) => match[1] === "100")[2]);
  const r200 = Number(rings.find((match) => match[1] === "200")[2]);
  assert.ok(r200 > r100 * 1.8, `200 yd ring should be about twice the 100 yd ring, got ${r100} vs ${r200}`);
});

test("include wind drift shifts impacts horizontally", () => {
  const rows = [
    { range: 100, drop: 0, wind: 0 },
    { range: 200, drop: 3.2, wind: 4.5 },
    { range: 300, drop: 8.1, wind: 9.2 },
  ];
  const center = targetImpactSvg(rows, {
    targetId: "idpa",
    zeroRange: 100,
    maxRange: 300,
    sightHeight: 1.5,
    distanceUnit: "yd",
    dropUnit: "in",
    includeWind: false,
  });
  const drifted = targetImpactSvg(rows, {
    targetId: "idpa",
    zeroRange: 100,
    maxRange: 300,
    sightHeight: 1.5,
    distanceUnit: "yd",
    dropUnit: "in",
    includeWind: true,
    windIsZero: false,
  });
  const cx = (svg) => [...svg.matchAll(/class="impact-mark"[\s\S]*?<circle cx="([^"]+)"/g)].map((match) => Number(match[1]));
  const centerXs = cx(center);
  const driftXs = cx(drifted);
  assert.ok(centerXs.length >= 2);
  assert.ok(centerXs.every((x) => Math.abs(x - centerXs[0]) < 0.2));
  assert.ok(driftXs.some((x, i) => Math.abs(x - centerXs[i]) > 1));
  assert.match(center, /Centerline impacts, vertical drop only/);
  assert.match(drifted, /Impacts include calculated wind drift/);
});

test("label layout keeps boxes from overlapping", () => {
  const marks = [
    { range: 50, y: 180, label: "50 yd" },
    { range: 100, y: 168, label: "100 yd" },
    { range: 200, y: 160, label: "200 yd apex" },
    { range: 300, y: 176, label: "300 yd" },
    { range: 36, y: 210, label: "36/325 yd (Zero)" },
    { range: 25, y: 222, label: "25 yd" },
    { range: 400, y: 280, label: "400 yd" },
    { range: 500, y: 340, label: "500 yd" },
  ];
  const laidOut = layoutImpactLabels(marks, {
    fontSize: 12,
    top: 28,
    bottom: 560,
    leftLabelX: 90,
    rightLabelX: 360,
  });
  assert.equal(laidOut.length, 8);
  assert.equal(labelsOverlap(laidOut), false);
  const sides = new Set(laidOut.map((mark) => mark.side));
  assert.equal(sides.has("left") && sides.has("right"), true);
});

test("rendered 5.56 and .308 silhouettes keep labels readable and non-overlapping", () => {
  for (const [loader, zero, sight] of [[load556, 36, 2.5], [load308, 100, 1.5]]) {
    const outcome = loader(zero);
    const svg = targetImpactSvg(rowsFromResult(outcome.result), {
      targetId: "idpa",
      zeroRange: zero,
      maxRange: 500,
      sightHeight: sight,
      distanceUnit: "yd",
      dropUnit: "in",
      groupMoa: 2,
    });
    const labels = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)" text-anchor="(start|end)" font-size="12"[^>]*>([^<]+)<\/text>/g)];
    assert.ok(labels.length >= 6, `expected several impact labels, got ${labels.length}`);
    const viewBox = svg.match(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/);
    assert.ok(viewBox);
    const svgW = Number(viewBox[1]);
    const boxes = labels.map((match) => {
      const text = match[4];
      const w = Math.max(28, text.length * 12 * 0.56);
      const x = match[3] === "start" ? Number(match[1]) : Number(match[1]) - w;
      return { x, y: Number(match[2]) - 8, w, h: 16 };
    });
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap = !(a.x + a.w + 2 <= b.x || b.x + b.w + 2 <= a.x || a.y + a.h + 2 <= b.y || b.y + b.h + 2 <= a.y);
        assert.equal(overlap, false, `${labels[i][4]} overlaps ${labels[j][4]}`);
      }
      assert.ok(boxes[i].x >= 0 && boxes[i].x + boxes[i].w <= svgW + 1, `${labels[i][4]} should stay inside the SVG`);
    }
  }
});
