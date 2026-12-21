import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { TABLE_SCROLL_HINT, tableScrollState } from "../js/table-scroll.js";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const cue = fs.readFileSync(new URL("../js/table-scroll.js", import.meta.url), "utf8");

test("table scroll state hides cues when the table fits and tracks overflow edges", () => {
  assert.deepEqual(tableScrollState({ scrollLeft: 0, clientWidth: 900, scrollWidth: 900 }), {
    overflowing: false,
    canScrollLeft: false,
    canScrollRight: false,
  });
  assert.deepEqual(tableScrollState({ scrollLeft: 0, clientWidth: 338, scrollWidth: 833 }), {
    overflowing: true,
    canScrollLeft: false,
    canScrollRight: true,
  });
  assert.deepEqual(tableScrollState({ scrollLeft: 240, clientWidth: 338, scrollWidth: 833 }), {
    overflowing: true,
    canScrollLeft: true,
    canScrollRight: true,
  });
  assert.deepEqual(tableScrollState({ scrollLeft: 495, clientWidth: 338, scrollWidth: 833 }), {
    overflowing: true,
    canScrollLeft: true,
    canScrollRight: false,
  });
});

test("range table markup includes an accessible overflow cue", () => {
  assert.equal(TABLE_SCROLL_HINT, "Scroll sideways for more columns.");
  assert.match(app, /id="rangeTableScrollHint"/);
  assert.match(app, /aria-label="Range table"/);
  assert.match(app, /aria-describedby="rangeTableScrollHint"/);
  assert.match(app, /class="table-frame"/);
  assert.match(app, /tabindex="0"/);
  assert.match(app, /refreshTableScrollCues/);
  assert.match(app, /TABLE_SCROLL_HINT/);
  assert.match(cue, /can-scroll-right/);
  assert.match(cue, /ResizeObserver/);
  assert.match(css, /\.table-scroll-hint/);
  assert.match(css, /\.table-frame\.can-scroll-right \.table-scroll-shell::after/);
  assert.match(css, /\.table-scroll:focus-visible/);
});

test("print CSS hides the table scroll hint and edge fades", () => {
  const print = css.slice(css.indexOf("@media print"));
  assert.match(print, /\.table-scroll-hint/);
  assert.match(print, /\.table-scroll-shell::before/);
  assert.match(print, /\.table-scroll-shell::after/);
  assert.match(print, /display: none !important/);
  assert.equal(html.includes("frame-ancestors"), false);
});
