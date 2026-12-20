import test from "node:test";
import assert from "node:assert/strict";
import { trajectoryChartSvg } from "../js/chart.js";

function polylinePoints(svg, color) {
  const match = svg.match(new RegExp(`stroke="${color}" stroke-width="2.2" points="([^"]+)"`));
  assert.ok(match, `missing ${color} polyline`);
  return match[1].split(" ").map((pair) => {
    const [x, y] = pair.split(",").map(Number);
    return { x, y };
  });
}

test("drop chart plots signed rise above the line of sight", () => {
  const svg = trajectoryChartSvg([
    { range: 50, drop: -0.9, wind: 0 },
    { range: 100, drop: -2.0, wind: 0 },
    { range: 150, drop: -1.8, wind: 0 },
    { range: 200, drop: 0, wind: 0 },
    { range: 300, drop: 8.4, wind: 0 },
  ], { dropUnit: "in", rangeUnit: "yd" });
  assert.match(svg, /0 \/ LOS/);
  assert.ok(svg.includes("-2.0") || svg.includes("-3.0") || svg.includes("-2"), "rise scale should include a negative tick");
  assert.match(svg, /− above \/ \+ below/);
  const pts = polylinePoints(svg, "#1f4e79");
  const zeroY = pts[3].y;
  assert.ok(pts[1].y < zeroY, "100 yd rise should plot above the LOS line");
  assert.ok(pts[4].y > zeroY, "300 yd drop should plot below the LOS line");
  assert.notEqual(pts[0].y, pts[1].y);
});

test("near-zero negative residual stays on the LOS line", () => {
  const svg = trajectoryChartSvg([
    { range: 100, drop: -0.000013, wind: 0 },
    { range: 200, drop: 4.4, wind: 0 },
    { range: 500, drop: 63.3, wind: 0 },
  ], { dropUnit: "in", rangeUnit: "yd" });
  assert.equal(svg.includes("-0.0"), false);
  assert.equal(svg.includes("-0"), false);
  const pts = polylinePoints(svg, "#1f4e79");
  const zeroY = pts[0].y;
  assert.ok(Math.abs(pts[0].y - zeroY) < 0.2, "zero-row residual should sit on the LOS line");
  assert.ok(pts[1].y > zeroY, "later drop should plot below the LOS line");
});

test("tiny real rise stays small against the above-LOS scale floor", () => {
  const svg = trajectoryChartSvg([
    { range: 50, drop: 0.2, wind: 0 },
    { range: 75, drop: -0.1, wind: 0 },
    { range: 100, drop: 0, wind: 0 },
    { range: 200, drop: 4.4, wind: 0 },
  ], { dropUnit: "in", rangeUnit: "yd" });
  assert.match(svg, /-2\.0/);
  assert.equal(svg.includes("-0.2"), false);
  const pts = polylinePoints(svg, "#1f4e79");
  const zeroY = pts[2].y;
  const risePx = zeroY - pts[1].y;
  assert.ok(pts[1].y < zeroY, "tiny rise should still plot above the LOS line");
  assert.ok(risePx < 8, `tiny -0.1 in rise should stay near the LOS line, got ${risePx} px`);
});

test("windage chart plots physical drift with + Right / − Left", () => {
  const rightWind = trajectoryChartSvg([
    { range: 100, drop: 0, wind: -4 },
    { range: 500, drop: 60, wind: -21 },
  ], { dropUnit: "in", rangeUnit: "yd" });
  const leftWind = trajectoryChartSvg([
    { range: 100, drop: 0, wind: 4 },
    { range: 500, drop: 60, wind: 21 },
  ], { dropUnit: "in", rangeUnit: "yd" });
  assert.match(rightWind, /\+ Right \/ − Left/);
  const rightPts = polylinePoints(rightWind, "#b45309");
  const leftPts = polylinePoints(leftWind, "#b45309");
  assert.ok(rightPts[1].y > rightPts[0].y, "3 o'clock wind should drift left, plotted downward");
  assert.ok(leftPts[1].y < leftPts[0].y, "9 o'clock wind should drift right, plotted upward");
});
