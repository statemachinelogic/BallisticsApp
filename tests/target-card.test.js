import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { calculateTrajectory } from "../engine/index.js";
import { csvEscape, buildCsv, buildXlsx } from "../js/export.js";
import {
  atmosphereSummaryForCard,
  buildTargetImpactModel,
  sanitizeTargetFilenamePart,
  standaloneTargetSvg,
  targetImpactFilename,
  targetPrintCardHtml,
} from "../js/target-card.js";

function load556(zeroYd = 36, maxYd = 500, windMph = 0) {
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

function resultFixture(overrides = {}) {
  const outcome = load556(overrides.zeroYd || 36, 500, overrides.windMph || 0);
  assert.equal(outcome.ok, true, outcome.error);
  return {
    ...outcome.result,
    timestamp: "2026-12-27T16:00:00.000Z",
    displayUnits: { distanceUnit: "yd", dropUnit: "in", velocityUnit: "fps", energyUnit: "ftlbf", angularUnit: "MOA" },
    displayForm: {
      rifleName: overrides.rifleName ?? "Ridge 5.56",
      ammunitionName: overrides.ammunitionName ?? "77 gr",
      distanceUnit: "yd",
      sightUnit: "in",
      angularUnit: "MOA",
      velocityUnit: "fps",
      zeroRange: String(overrides.zeroYd || 36),
      maxRange: "500",
      sightHeight: "2.5",
      dragModel: "G1",
      bc: "0.372",
      mv: "2750",
      windSpeed: String(overrides.windMph || 0),
    },
    weather: overrides.weather || {
      source: "fetched",
      placeName: "Range <North>",
      latitude: 39.1,
      longitude: -84.5,
    },
    angularUnit: "MOA",
  };
}

function displayRows(result) {
  return result.rows.map((row) => ({
    range: (row.rangeM / 0.9144).toFixed(1),
    drop: (row.dropM / 0.0254).toFixed(1),
    elevation: row.elevation.toFixed(1),
    elevationClicks: String(Math.round(row.elevation / 0.25)),
    windHold: row.windHold == null ? "" : row.windHold.toFixed(1),
    windClicks: "",
    velocity: (row.velocityMps / 0.3048).toFixed(0),
    energy: "1",
    timeS: row.timeS.toFixed(3),
    isZeroRow: row.isZeroRow,
  }));
}

function xlsxText(bytes) {
  return new TextDecoder().decode(bytes);
}

test("filename sanitization keeps a descriptive target-impact name and strips unsafe characters", () => {
  assert.equal(targetImpactFilename({ targetId: "idpa", zeroRange: 36, distanceUnit: "yd" }, "png"), "target-impact-idpa-36yd.png");
  assert.equal(targetImpactFilename({ targetId: "uspsa", zeroRange: 100, distanceUnit: "yd" }, "svg"), "target-impact-uspsa-100yd.svg");
  assert.equal(sanitizeTargetFilenamePart('IDPA/36:*?"<>|'), "IDPA-36");
  assert.equal(sanitizeTargetFilenamePart("  yd  "), "yd");
  assert.equal(sanitizeTargetFilenamePart("???"), "");
  assert.equal(sanitizeTargetFilenamePart("CON"), "target-CON");
  assert.equal(targetImpactFilename({ targetId: "idpa", zeroRange: 36, distanceUnit: "yd<script>" }, "svg"), "target-impact-idpa-36yd-script.svg");
});

test("standalone SVG is self-contained, inline-styled, and includes header plus disclaimer", () => {
  const result = resultFixture();
  const svg = standaloneTargetSvg(result, {
    targetId: "idpa",
    groupMoa: 2,
    includeWind: false,
    omitLocation: true,
    omitCoordinates: true,
  });
  assert.match(svg, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /font-family="Segoe UI, sans-serif"/);
  assert.match(svg, /fill="#f7f4ee"/);
  assert.match(svg, /Ridge 5.56/);
  assert.match(svg, /G1/);
  assert.match(svg, /BC 0.372/);
  assert.match(svg, /MV 2750/);
  assert.match(svg, /36 yd/);
  assert.match(svg, /IDPA/);
  assert.match(svg, /17\.38/);
  assert.match(svg, /Group rings 2 MOA/);
  assert.match(svg, /Wind Centerline/);
  assert.match(svg, /calculated estimates/);
  assert.match(svg, /not a firing solution/);
  assert.equal(svg.includes("Range <North>"), false);
  assert.equal(svg.includes("39.1"), false);
  assert.equal(/<link\b/i.test(svg), false);
  assert.equal(/@import/i.test(svg), false);
  assert.equal(svg.includes("tabindex="), false);
  const model = buildTargetImpactModel(result, { targetId: "idpa", zeroRange: 36, maxRange: 500, sightHeight: 2.5 });
  assert.ok(model.farZeroRange > 250);
  assert.match(svg, /far zero/);
});

test("standalone SVG does not duplicate the rifle/load title as a subtitle", () => {
  const result = resultFixture();
  const svg = standaloneTargetSvg(result, {
    targetId: "idpa",
    omitLocation: true,
    omitCoordinates: true,
  });
  const title = "Ridge 5.56 · 77 gr";
  const textNodes = [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]);
  assert.equal(textNodes.filter((text) => text === title).length, 1);
  assert.equal(textNodes[0], title);
  assert.equal(textNodes[1], "G1 · BC 0.372 · MV 2750 ft/s");
  const untitled = standaloneTargetSvg(resultFixture({ rifleName: "", ammunitionName: "" }), {
    omitLocation: true,
  });
  const untitledNodes = [...untitled.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]);
  assert.equal(untitledNodes[0], "Target impact card");
  assert.equal(untitledNodes.filter((text) => text === "Target impact card").length, 1);
});

test("standalone SVG and print card omit location unless privacy boxes allow it", () => {
  const result = resultFixture();
  const omitted = standaloneTargetSvg(result, { omitLocation: true, omitCoordinates: true, place: "Range North", coordinates: "39.1, -84.5" });
  assert.equal(omitted.includes("Range North"), false);
  assert.equal(omitted.includes("39.1"), false);
  const placeOnly = standaloneTargetSvg(result, { omitLocation: false, omitCoordinates: true, place: "Range North", coordinates: "39.1, -84.5" });
  assert.match(placeOnly, /Range North/);
  assert.equal(placeOnly.includes("39.1"), false);
  const full = standaloneTargetSvg(result, { omitLocation: false, omitCoordinates: false, place: "Range North", coordinates: "39.1, -84.5" });
  assert.match(full, /Range North/);
  assert.match(full, /39\.1, -84\.5/);
  const summary = atmosphereSummaryForCard(result, { omitLocation: true, place: "Secret", coordinates: "1, 2" });
  assert.equal(summary.includes("Secret"), false);
});

test("standalone SVG escapes interpolated labels", () => {
  const result = resultFixture({ rifleName: `<img src=x onerror=alert(1)>` });
  const svg = standaloneTargetSvg(result, { omitLocation: true });
  assert.equal(svg.includes("<img"), false);
  assert.match(svg, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test("print-card markup includes header fields, silhouette, impact table, and disclaimer", () => {
  const result = resultFixture({ windMph: 10 });
  const html = targetPrintCardHtml(result, {
    targetId: "uspsa",
    groupMoa: 1,
    includeWind: true,
    omitLocation: true,
    omitCoordinates: true,
  });
  assert.match(html, /class="target-print-card"/);
  assert.match(html, /Target impact card/);
  assert.match(html, /Ridge 5.56/);
  assert.match(html, /USPSA/);
  assert.match(html, /17\.72/);
  assert.match(html, /1 MOA/);
  assert.match(html, /Wind drift/);
  assert.match(html, /class="target-impact-svg"/);
  assert.match(html, /Zone \/ note/);
  assert.match(html, /Hold \(MOA\)/);
  assert.match(html, /Wind \/ lateral/);
  assert.match(html, /Zero/);
  assert.match(html, /calculated estimates/);
  assert.equal(html.includes("Range <North>"), false);
  const escaped = targetPrintCardHtml(resultFixture({ rifleName: `"><script>alert(1)</script>` }), { omitLocation: true });
  assert.equal(escaped.includes("<script>"), false);
  assert.match(escaped, /&quot;&gt;&lt;script&gt;/);
});

test("CSV Target Impact summary keeps range-table columns and escapes formula injection", () => {
  const result = resultFixture({ rifleName: "=CMD|' /C calc'!A0" });
  const csv = buildCsv(result, displayRows(result), {
    omitLocation: true,
    omitCoordinates: true,
    targetImpact: { targetId: "idpa", groupMoa: 0, includeWind: false },
  });
  assert.match(csv, /target_impact_preset,IDPA/);
  assert.match(csv, /target_impact_group_rings,Off/);
  assert.match(csv, /target_impact_wind_mode,Centerline/);
  assert.match(csv, /target_impact_zero,36 yd/);
  assert.match(csv, /target_impact_far_zero,/);
  assert.match(csv, /target_impact_marks,/);
  assert.match(csv, /range_yd,drop_in,come_up_MOA,elev_clicks/);
  assert.equal(csv.includes("=CMD"), true);
  assert.match(csv, /target_impact_load,'=CMD\|' \/C calc'!A0/);
  assert.equal(csvEscape("=CMD"), "'=CMD");
  const injected = buildCsv(resultFixture({ rifleName: "+SUM(A1)" }), displayRows(result), {
    targetImpact: { targetId: "uspsa", groupMoa: 3, includeWind: true },
  });
  assert.match(injected, /target_impact_preset,USPSA/);
  assert.match(injected, /target_impact_group_rings,3 MOA/);
  assert.match(injected, /target_impact_wind_mode,Wind drift/);
  assert.match(injected, /target_impact_load,'\+SUM\(A1\)/);
});

test("XLSX TargetImpact sheet keeps Inputs and Table and escapes XML", () => {
  const result = resultFixture({ rifleName: `Load <A> & "B"` });
  const xlsx = buildXlsx(result, displayRows(result), {
    omitLocation: true,
    targetImpact: { targetId: "idpa", groupMoa: 2, includeWind: false },
  });
  const text = xlsxText(xlsx);
  assert.match(text, /sheet name="Inputs"/);
  assert.match(text, /sheet name="Table"/);
  assert.match(text, /sheet name="TargetImpact"/);
  assert.match(text, /worksheets\/sheet3.xml/);
  assert.match(text, /near_zero/);
  assert.match(text, /far_zero/);
  assert.match(text, /first_off_target/);
  assert.match(text, /group_rings/);
  assert.match(text, /2 MOA/);
  assert.match(text, /zone_note/);
  assert.match(text, /Load &lt;A&gt; &amp; &quot;B&quot;/);
  assert.equal(text.includes(`Load <A> & "B"`), false);
  assert.match(text, /calculated estimates/);
});

test("app wires print, download, afterprint cleanup, and export Target Impact options", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(app, /printTargetCard/);
  assert.match(app, /downloadTargetSvg/);
  assert.match(app, /downloadTargetPng/);
  assert.match(app, /afterprint/);
  assert.match(app, /printing-target-card/);
  assert.match(app, /textContent = message/);
  assert.match(html, /id="printTargetCard"/);
  assert.match(html, /id="downloadTargetSvg"/);
  assert.match(html, /id="downloadTargetPng"/);
  assert.match(html, /data-print-target-card|Print target card/);
  assert.match(app, /Download target SVG/);
  assert.match(app, /Download target PNG/);
});

test("print CSS keeps the target card compact and hides the download status line", () => {
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  const print = css.slice(css.indexOf("@media print"));
  assert.match(print, /\.target-card-status/);
  assert.match(print, /#exportStatus/);
  assert.match(print, /\.target-actions/);
  assert.match(print, /body\.printing-target-card \.target-print-svg \.target-impact-svg/);
  assert.match(print, /max-height:\s*4\.25in/);
  assert.match(print, /grid-template-columns:\s*1fr 1fr !important/);
  assert.match(print, /padding:\s*0\.05rem 0\.12rem/);
  assert.match(print, /body\.printing-target-card \.target-print-card \.disclaimer/);
});
