import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { csvEscape, buildCsv } from "../js/export.js";
import { applyAllowedForm, pickAllowedFormFields, ALLOWED_FORM_FIELDS } from "../js/form-apply.js";
import {
  MAX_IMPORT_BYTES,
  TRUING_FIELDS,
  buildSessionExport,
  parseJsonSafe,
  parseSessionImport,
} from "../js/session-file.js";
import { createAppServer, SECURITY_HEADERS } from "../scripts/serve.js";
import { purgeLegacyLocalStorage } from "../js/storage.js";
import {
  FETCH_PRIVACY,
  fetchWeather,
  searchPlaces,
} from "../js/weather.js";
import { calculateTrajectory } from "../engine/index.js";
import { CASE_308 } from "./helpers.js";
import { trajectoryChartSvg } from "../js/chart.js";
import { buildPocketDopeSvg } from "../js/pocket.js";
import { targetImpactSvg } from "../js/target-impact.js";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const sampleProfile = {
  id: "p1",
  name: "Match rifle",
  rifleName: "Match rifle",
  ammunitionName: "175 SMK",
  caliber: "0.308",
  weight: "175",
  bc: "0.243",
  mv: "2600",
  dragModel: "G7",
  sightHeight: "1.5",
  zeroRange: "100",
  zeroHeight: "0",
  bcReference: "asm",
  units: {
    distanceUnit: "yd",
    sightUnit: "in",
    caliberUnit: "in",
    weightUnit: "gr",
    velocityUnit: "fps",
  },
};

const sampleForm = {
  rifleName: "Match rifle",
  ammunitionName: "175 SMK",
  distanceUnit: "yd",
  angularUnit: "MOA",
  velocityUnit: "fps",
  weightUnit: "gr",
  caliberUnit: "in",
  sightUnit: "in",
  tempUnit: "F",
  pressureUnit: "inHg",
  windUnit: "mph",
  energyUnit: "ftlbf",
  altitudeUnit: "ft",
  zeroRange: "100",
  sightHeight: "1.5",
  zeroHeight: "0",
  caliber: "0.308",
  weight: "175",
  dragModel: "G7",
  bc: "0.243",
  bcReference: "asm",
  mv: "2600",
  maxRange: "500",
  step: "25",
  shootingAngle: "0",
  distanceBasis: "los",
  windSpeed: "0",
  windDirection: "",
  clickValue: "0.25",
  loadPreset: "",
  atmosphereMode: "icao",
  temperature: "59",
  pressure: "29.92",
  pressureType: "station",
  humidity: "50",
  altitude: "0",
  spinDriftEnabled: false,
  twistRate: "10",
  twistUnit: "in",
  twistDirection: "right",
  bulletLength: "",
  coriolisEnabled: false,
  shooterLatitude: "",
  shootingAzimuth: "",
};

test("app source never writes user data to localStorage", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const storage = fs.readFileSync(new URL("../js/storage.js", import.meta.url), "utf8");
  assert.equal(app.includes("localStorage.setItem"), false);
  assert.equal(app.includes("window.localStorage"), false);
  assert.equal(app.includes("saveInputs"), false);
  assert.equal(app.includes("saveWeather"), false);
  assert.match(app, /purgeLegacyLocalStorage\(\)/);
  assert.equal(storage.includes("setItem"), false);
  assert.match(storage, /removeItem/);
});

test("legacy ballistics.v1 keys are removed and unrelated keys stay", () => {
  const storage = memoryStorage({
    "ballistics.v1.inputs": "{\"schema\":1}",
    "ballistics.v1.weatherCache": "{\"latitude\":39.7}",
    "ballistics.v1.recentPlaces": "[]",
    "ballistics.v1.profiles": "[]",
    "ballistics.v1.extra": "stale",
    theme: "light",
  });
  const result = purgeLegacyLocalStorage(storage);
  assert.equal(result.ok, true);
  assert.equal(storage.getItem("ballistics.v1.inputs"), null);
  assert.equal(storage.getItem("ballistics.v1.weatherCache"), null);
  assert.equal(storage.getItem("ballistics.v1.recentPlaces"), null);
  assert.equal(storage.getItem("ballistics.v1.profiles"), null);
  assert.equal(storage.getItem("ballistics.v1.extra"), null);
  assert.equal(storage.getItem("theme"), "light");
});

test("purgeLegacyLocalStorage fails closed when storage throws", () => {
  const result = purgeLegacyLocalStorage({
    get length() { throw new Error("blocked"); },
    key() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  });
  assert.equal(result.ok, false);
});

test("session JSON round-trip preserves profiles, bcReference, inputs, and units", () => {
  const exported = buildSessionExport({
    form: sampleForm,
    profiles: [sampleProfile],
    exportedAt: "2026-12-20T21:00:00.000Z",
  });
  assert.equal(exported.schemaVersion, 1);
  assert.equal(exported.form.bcReference, "asm");
  assert.equal(exported.form.distanceUnit, "yd");
  assert.equal(exported.profiles[0].bcReference, "asm");
  assert.equal("latitude" in exported.form, false);
  assert.equal("longitude" in exported.form, false);
  assert.equal("weatherCache" in exported, false);
  const parsed = parseSessionImport(JSON.stringify(exported));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.session.form.rifleName, "Match rifle");
  assert.equal(parsed.session.form.bcReference, "asm");
  assert.equal(parsed.session.form.angularUnit, "MOA");
  assert.equal(parsed.session.profiles[0].bcReference, "asm");
  assert.equal(parsed.session.profiles[0].bc, "0.243");
  assert.equal(parsed.session.profiles[0].units.velocityUnit, "fps");
});

test("oversized session files are rejected", () => {
  const huge = `{"schemaVersion":1,"form":{},"profiles":[],"pad":"${"x".repeat(MAX_IMPORT_BYTES)}"}`;
  const parsed = parseSessionImport(huge, { byteLength: MAX_IMPORT_BYTES + 1 });
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /256 KB/);
});

test("malformed JSON is rejected without throwing", () => {
  const parsed = parseSessionImport("{not json");
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /not valid JSON/);
});

test("prototype-pollution keys are stripped and cannot pollute Object.prototype", () => {
  const polluted = '{"schemaVersion":1,"app":"ballistics-calculator","form":{"rifleName":"Safe","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}},"profiles":[]}';
  const parsed = parseSessionImport(polluted);
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /blocked keys/);
  assert.equal(Object.prototype.polluted, undefined);
  const stripped = parseJsonSafe('{"rifleName":"Safe","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}');
  assert.equal(stripped.rifleName, "Safe");
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(stripped, "__proto__"), false);
  const blocked = parseSessionImport('{"schemaVersion":1,"form":{},"profiles":[],"prototype":{"polluted":true}}');
  assert.equal(blocked.ok, false);
});

test("CSV formula neutralization covers signed expressions, whitespace, and real negatives", () => {
  assert.equal(csvEscape("-1+1"), "'-1+1");
  assert.equal(csvEscape(" =SUM(A1:A2)"), "' =SUM(A1:A2)");
  assert.equal(csvEscape("+cmd"), "'+cmd");
  assert.equal(csvEscape("@SUM"), "'@SUM");
  assert.equal(csvEscape("-12.5"), "-12.5");
  assert.equal(csvEscape("  -12.5"), "  -12.5");
  const outcome = calculateTrajectory(CASE_308);
  const result = {
    ...outcome.result,
    timestamp: "2026-12-20T21:00:00.000Z",
    displayUnits: { distanceUnit: "yd", dropUnit: "in", velocityUnit: "fps", energyUnit: "ftlbf" },
    weather: { source: "standard" },
    provenance: {
      ...outcome.result.provenance,
      resolvedInputs: { ...outcome.result.provenance.resolvedInputs, rifleName: "-1+1" },
    },
  };
  const csv = buildCsv(result, [], {});
  assert.match(csv, /rifle,'-1\+1/);
});

test("device GPS coordinates keep the browser-reported precision", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const weather = fs.readFileSync(new URL("../js/weather.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(app, /latitude: pos\.coords\.latitude/);
  assert.match(app, /longitude: pos\.coords\.longitude/);
  assert.equal(app.includes("roundedGpsPlace"), false);
  assert.equal(app.includes("roundGpsCoordinate"), false);
  assert.equal(weather.includes("roundGpsCoordinate"), false);
  assert.equal(weather.includes("toFixed(2)"), false);
  assert.equal(html.includes("rounded to about 1 km"), false);
});

test("privacy-by-default export checkboxes start checked and reset restores them", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="omitCoordinates"[^>]*checked/);
  assert.match(html, /id="omitLocation"[^>]*checked/);
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /\$\("omitCoordinates"\)\.checked = true/);
  assert.match(app, /\$\("omitLocation"\)\.checked = true/);
});

test("applyForm rejects non-allowlisted keys", () => {
  const fields = {
    rifleName: { value: "", type: "text" },
    latitude: { value: "keep", type: "number" },
    evil: { value: "nope", type: "text" },
  };
  const picked = pickAllowedFormFields({
    rifleName: "Allowed",
    latitude: "39.7",
    evil: "drop-me",
    __proto__: { polluted: true },
  });
  assert.equal(picked.rifleName, "Allowed");
  assert.equal(picked.latitude, undefined);
  assert.equal(picked.evil, undefined);
  applyAllowedForm({
    rifleName: "Allowed",
    latitude: "39.7",
    evil: "drop-me",
  }, (id) => fields[id]);
  assert.equal(fields.rifleName.value, "Allowed");
  assert.equal(fields.latitude.value, "keep");
  assert.equal(fields.evil.value, "nope");
  assert.equal(ALLOWED_FORM_FIELDS.has("latitude"), false);
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /applyAllowedForm\(form, \$\)/);
});

test("weather fetches omit credentials and suppress the referrer", async () => {
  const seen = [];
  await searchPlaces("Denver", async (url, options) => {
    seen.push({ url: String(url), options });
    return { ok: true, json: async () => ({ results: [] }) };
  });
  await fetchWeather(39.74, -104.99, async (url, options) => {
    seen.push({ url: String(url), options });
    return {
      ok: true,
      json: async () => ({
        elevation: 1600,
        current: {
          time: "2026-12-20T03:00",
          temperature_2m: 1,
          relative_humidity_2m: 33,
          surface_pressure: 830,
          pressure_msl: 1012,
          wind_speed_10m: 3,
          wind_direction_10m: 180,
          wind_gusts_10m: 5,
        },
      }),
    };
  });
  assert.equal(seen.length, 2);
  for (const call of seen) {
    assert.equal(call.options.referrerPolicy, "no-referrer");
    assert.equal(call.options.credentials, "omit");
  }
  assert.deepEqual(FETCH_PRIVACY, { referrerPolicy: "no-referrer", credentials: "omit" });
});

test("chart and pocket markup escape interpolated labels and XML control characters", () => {
  const svg = trajectoryChartSvg(
    [{ range: 100, drop: 1, wind: 0 }, { range: 200, drop: 4, wind: 0 }],
    { dropUnit: "in", rangeUnit: "yd<script>", compareRows: [{ range: 100, drop: 2, wind: 0 }], primaryLabel: "<b>A</b>", compareLabel: "B&C" },
  );
  assert.equal(svg.includes("<script>"), false);
  assert.match(svg, /yd&lt;script&gt;/);
  assert.match(svg, /&lt;b&gt;A&lt;\/b&gt;/);
  assert.match(svg, /B&amp;C/);
  const pocket = buildPocketDopeSvg({
    displayForm: { ammunitionName: "O'Brien\u0001", zeroRange: "100", distanceUnit: "yd", bc: "0.4", dragModel: "G1", mv: "2700" },
    weather: {},
    angularUnit: "MOA",
  }, [], {});
  assert.equal(pocket.includes("\u0001"), false);
  assert.match(pocket, /O&#39;Brien/);
  const target = targetImpactSvg(
    [{ range: 100, drop: 0, wind: 0 }, { range: 200, drop: 4, wind: 1 }],
    { targetId: "idpa", zeroRange: 100, maxRange: 200, distanceUnit: "yd<img>", dropUnit: "in", sightHeight: 1.5 },
  );
  assert.equal(target.includes("<img>"), false);
  assert.match(target, /yd&lt;img&gt;/);
});

test("imported truing records accept only the closed allowlist of known fields", () => {
  const allowed = {
    solveFor: "mv",
    originalLabel: "2480 ft/s",
    truedLabel: "2600 ft/s",
    originalValue: "2480",
    truedValue: "2600",
    observedRange: "875",
    observedDrop: "283.5",
    dropUnit: "in",
    distanceUnit: "yd",
  };
  const ok = parseSessionImport(JSON.stringify({
    schemaVersion: 1,
    form: {},
    profiles: [],
    truingProvenance: allowed,
  }));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.session.truingProvenance, allowed);
  assert.deepEqual(Object.keys(ok.session.truingProvenance).sort(), [...TRUING_FIELDS].sort());

  const rejected = parseSessionImport(JSON.stringify({
    schemaVersion: 1,
    form: {},
    profiles: [],
    truingProvenance: { ...allowed, extraField: "drop-me", note: "arbitrary" },
  }));
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /unexpected fields/);
});

test("successful JSON import clears leftover location inputs and reset clears import status", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const importFn = app.slice(app.indexOf("async function onImportSessionFile"), app.indexOf("function init"));
  assert.match(importFn, /\$\("latitude"\)\.value = ""/);
  assert.match(importFn, /\$\("longitude"\)\.value = ""/);
  assert.match(importFn, /\$\("placeQuery"\)\.value = ""/);
  assert.match(importFn, /state\.weatherCache = null/);
  const resetFn = app.slice(app.indexOf("function resetInputs"), app.indexOf("function clearSession"));
  assert.match(resetFn, /\$\("sessionStatus"\)\.textContent = ""/);
});

test("service worker caches the app shell only for successful HTML navigations", () => {
  const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  const navigate = sw.slice(sw.indexOf('request.mode === "navigate"'), sw.indexOf("event.respondWith(\n    fetch(request).then((response) => {"));
  assert.match(sw, /async function isAppShellResponse/);
  assert.match(sw, /response\.ok/);
  assert.match(sw, /text\/html/);
  assert.match(sw, /id="inputs-panel"/);
  assert.match(navigate, /isAppShellResponse\(response\)/);
  assert.equal(navigate.includes("cache.put(\"./index.html\", copy)") && !navigate.includes("isAppShellResponse"), false);
});

test("local server sends security headers on 404 and 403 responses", async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const missing = await fetch(`http://127.0.0.1:${port}/no-such-page`);
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), "Not found");
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(missing.headers.get(name), value);
    }
    const forbidden = await fetch(`http://127.0.0.1:${port}/../package.json`);
    assert.equal([403, 404].includes(forbidden.status), true);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(forbidden.headers.get(name), value);
    }
    const traversal = await fetch(`http://127.0.0.1:${port}/%2e%2e/package.json`);
    assert.equal([403, 404].includes(traversal.status), true);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(traversal.headers.get(name), value);
    }
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test("security headers and privacy markup are present", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const serve = fs.readFileSync(new URL("../scripts/serve.js", import.meta.url), "utf8");
  const headers = fs.readFileSync(new URL("../_headers", import.meta.url), "utf8");
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.match(html, /autocomplete="off"/);
  assert.match(html, /id="rifleName"[^>]*autocomplete="off"/);
  assert.match(html, /id="profileName"[^>]*autocomplete="off"/);
  assert.match(html, /id="placeQuery"[^>]*autocomplete="off"/);
  assert.match(html, /id="latitude"[^>]*autocomplete="off"/);
  assert.match(html, /id="downloadSession"/);
  assert.match(html, /id="importSession"/);
  assert.match(html, /id="clearSession"/);
  assert.match(serve, /frame-ancestors 'none'/);
  assert.match(serve, /X-Frame-Options": "DENY"/);
  assert.match(serve, /Cross-Origin-Opener-Policy": "same-origin"/);
  assert.match(headers, /frame-ancestors 'none'/);
  assert.match(headers, /X-Frame-Options: DENY/);
  assert.match(headers, /Referrer-Policy: no-referrer/);
  assert.match(headers, /Cross-Origin-Resource-Policy: same-origin/);
});

function cspDirectives(value) {
  return value.split(";").map((part) => part.trim()).filter(Boolean);
}

test("meta CSP omits HTTP-only frame-ancestors and stays aligned with header policy", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const serve = fs.readFileSync(new URL("../scripts/serve.js", import.meta.url), "utf8");
  const headers = fs.readFileSync(new URL("../_headers", import.meta.url), "utf8");
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(meta, "index.html should include a meta CSP tag");
  const metaDirectives = cspDirectives(meta[1]);
  const headerLine = headers.split("\n").find((line) => line.includes("Content-Security-Policy:"));
  assert.ok(headerLine, "_headers should send a Content-Security-Policy");
  const headerDirectives = cspDirectives(headerLine.replace(/^\s*Content-Security-Policy:\s*/, ""));

  assert.equal(metaDirectives.includes("frame-ancestors 'none'"), false);
  assert.equal(meta[1].includes("frame-ancestors"), false);
  assert.equal(metaDirectives.includes("font-src 'self'"), true);
  assert.deepEqual(metaDirectives, headerDirectives.filter((directive) => !directive.startsWith("frame-ancestors")));
  assert.equal(headerDirectives.includes("frame-ancestors 'none'"), true);
  assert.equal(headerDirectives.includes("font-src 'self'"), true);
  assert.match(serve, /"font-src 'self'"/);
  assert.match(serve, /"frame-ancestors 'none'"/);
});
