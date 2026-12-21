import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { calculateTrajectory } from "../engine/index.js";
import { CASE_308 } from "./helpers.js";
import { alignComparisonRows, snapshotLoad } from "../js/compare.js";
import { trajectoryChartSvg } from "../js/chart.js";
import { buildPocketDopeSvg } from "../js/pocket.js";
import {
  fetchWeather,
  localWeatherStatus,
  relativeWindFromCompass,
  weatherFieldsForUnits,
  weatherFillFailureMessage,
} from "../js/weather.js";
import { PRECACHE_URLS, shouldRegisterServiceWorker } from "../js/pwa.js";
import { isCalculationInput } from "../js/form-units.js";

test("load comparison reports Load B minus Load A deltas", () => {
  const a = calculateTrajectory(CASE_308);
  const b = calculateTrajectory({ ...CASE_308, muzzleVelocityMps: 780 });
  assert.equal(a.ok && b.ok, true);
  const rows = alignComparisonRows(a.result, b.result);
  assert.ok(rows.length > 0);
  const last = rows.at(-1);
  assert.ok(last.dropB > last.dropA);
  assert.ok(last.dropDeltaM > 0);
  assert.ok(last.velocityB < last.velocityA);
  const snap = snapshotLoad(a.result, [], { ammunitionName: "A" }, "Load A (Baseline)");
  assert.equal(snap.label, "Load A (Baseline)");
});

test("comparison chart overlays Load B with a dashed stroke and legend", () => {
  const svg = trajectoryChartSvg(
    [
      { range: 100, drop: 0, wind: 0 },
      { range: 500, drop: 60, wind: -8 },
    ],
    {
      dropUnit: "in",
      rangeUnit: "yd",
      compareRows: [
        { range: 100, drop: 0.2, wind: 0 },
        { range: 500, drop: 72, wind: -10 },
      ],
      primaryLabel: "Load A",
      compareLabel: "Load B",
    },
  );
  assert.match(svg, /Load A/);
  assert.match(svg, /Load B/);
  assert.match(svg, /stroke-dasharray="6 4"/);
  assert.match(svg, /\+ Right \/ − Left/);
  assert.match(svg, /− above \/ \+ below/);
});

test("pocket DOPE card lists range, holds, and respects privacy flags", () => {
  const outcome = calculateTrajectory(CASE_308);
  const result = {
    ...outcome.result,
    displayForm: { ammunitionName: "Test load", zeroRange: "100", distanceUnit: "yd", bc: "0.475", dragModel: "G1", mv: "2700" },
    weather: { placeName: "Secret Range", latitude: 40.1, longitude: -105.2 },
  };
  const rows = [{
    range: "500",
    elevation: "12.3",
    elevationClicks: "49",
    windHold: "1.2 R",
    windClicks: "5",
    velocity: "1800",
    mach: 1.6,
    isZeroRow: false,
  }];
  const open = buildPocketDopeSvg(result, rows, {});
  assert.match(open, /Pocket DOPE/);
  assert.match(open, /Vel \/ Mach/);
  assert.match(open, /1.60/);
  assert.match(open, /500/);
  assert.match(open, /12.3/);
  assert.match(open, /not a firing solution/);
  assert.match(open, /Secret Range/);
  assert.match(open, /40.1000/);
  const hidden = buildPocketDopeSvg(result, rows, { omitLocation: true });
  assert.equal(hidden.includes("Secret Range"), false);
  assert.equal(hidden.includes("40.1"), false);
  assert.equal(hidden.includes("40.1000"), false);
  const noCoords = buildPocketDopeSvg(result, rows, { omitCoordinates: true });
  assert.match(noCoords, /Secret Range/);
  assert.equal(noCoords.includes("40.1"), false);
  assert.equal(noCoords.includes("40.1000"), false);
});

test("weather fill converts Open-Meteo values into the active units", () => {
  const cache = {
    provider: "Open-Meteo",
    fetchedAt: Date.now(),
    observationTime: "2026-12-20T03:00",
    elevationM: 1609.344,
    temperatureC: 10,
    humidityPercent: 40,
    stationPressureHpa: 840,
    weatherWindSpeedMps: 4.4704,
    weatherWindFromDeg: 270,
  };
  const us = weatherFieldsForUnits(cache, { tempUnit: "F", pressureUnit: "inHg", altitudeUnit: "ft", windUnit: "mph" });
  assert.ok(Math.abs(us.temperature - 50) < 0.05);
  assert.ok(Math.abs(us.pressure - 24.81) < 0.05);
  assert.equal(us.pressureType, "station");
  assert.equal(us.humidity, 40);
  assert.ok(Math.abs(us.altitude - 5280) < 1);
  assert.ok(Math.abs(us.windSpeed - 10) < 0.05);
  const metric = weatherFieldsForUnits(cache, { tempUnit: "C", pressureUnit: "hPa", altitudeUnit: "m", windUnit: "mps" });
  assert.equal(metric.temperature, 10);
  assert.equal(metric.pressure, 840);
  assert.equal(metric.altitude, 1609);
  assert.equal(relativeWindFromCompass(270, 180), 90);
  assert.match(localWeatherStatus(cache), /Open-Meteo/);
  assert.match(weatherFillFailureMessage("offline"), /No network/);
  assert.match(weatherFillFailureMessage("denied"), /not granted/);
});

test("weather fetch helper uses the keyless Open-Meteo forecast URL", async () => {
  let seen = "";
  const cache = await fetchWeather(39.7, -104.9, async (url) => {
    seen = String(url);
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
  assert.match(seen, /^https:\/\/api\.open-meteo\.com\/v1\/forecast/);
  assert.equal(cache.stationPressureHpa, 830);
  assert.equal(cache.elevationM, 1600);
});

test("PWA helpers keep localhost registration optional and list static assets", () => {
  assert.equal(shouldRegisterServiceWorker({}, { protocol: "https:" }), false);
  assert.equal(shouldRegisterServiceWorker({ serviceWorker: {} }, { protocol: "file:" }), false);
  assert.equal(shouldRegisterServiceWorker({ serviceWorker: {} }, { protocol: "http:" }), true);
  const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.webmanifest", import.meta.url), "utf8"));
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(sw, /ballistics-static-v2\.0\.21/);
  assert.match(sw, /isPrecacheRequest/);
  assert.match(html, /id="weatherFetchError"/);
  assert.match(html, /class="weather-row"/);
  assert.match(html, /class="shot-row"/);
  assert.match(html, /class="span-2"/);
  assert.match(html, /Location &amp; Weather/);
  assert.match(sw, /fetch\(request\)/);
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /caches\.delete/);
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.short_name, "Ballistics");
  assert.ok(manifest.icons.length >= 2);
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /icons\/favicon\.svg/);
  assert.equal(fs.existsSync(new URL("../icons/favicon.svg", import.meta.url)), true);
  assert.equal(fs.existsSync(new URL("../icons/icon-192.png", import.meta.url)), true);
  for (const url of PRECACHE_URLS) {
    if (url === "./") continue;
    assert.equal(fs.existsSync(new URL(`../${url.replace("./", "")}`, import.meta.url)), true, url);
  }
  assert.equal(isCalculationInput("truingRange"), false);
  assert.equal(isCalculationInput("spinDriftEnabled"), true);
  assert.equal(isCalculationInput("twistUnit"), true);
});
