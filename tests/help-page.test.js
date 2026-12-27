import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CACHE_VERSION, PRECACHE_URLS } from "../js/pwa.js";
import { applyHelpView, isHelpHash, isHelpSectionHash } from "../js/help-view.js";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const pwa = fs.readFileSync(new URL("../js/pwa.js", import.meta.url), "utf8");

const INPUT_LABELS = [
  "US / Metric",
  "MOA / MIL",
  "Advanced units",
  "Rifle or barrel name",
  "Zero range",
  "Sight height",
  "Zero height",
  "Turret click value",
  "Quick-pick load",
  "Ammunition name",
  "Caliber / diameter",
  "Bullet weight",
  "Drag model",
  "Ballistic coefficient",
  "BC reference",
  "Muzzle velocity",
  "Maximum range",
  "Step size",
  "Shooting angle, degrees",
  "Range basis",
  "Wind speed",
  "Wind clock",
  "Direction relative to the line of fire, degrees",
  "Atmosphere mode",
  "Temperature",
  "Pressure type",
  "Humidity, percent",
  "Altitude",
  "Fill local weather",
  "Place name / Search place",
  "Use my location",
  "Latitude / Longitude",
  "Fetch current weather",
  "Confirm checkbox",
  "Stale-weather checkbox",
  "Recent places",
  "Observed range",
  "Observed drop",
  "Drop unit",
  "Solve for",
  "Solve truing / Apply to load",
  "Include spin drift",
  "Barrel twist rate / unit / direction",
  "Bullet length",
  "Include Coriolis and Eötvös",
  "Shooter latitude",
  "Shooting azimuth",
  "Profile name",
  "Save rifle and ammunition profile",
  "Load profile / Delete profile",
  "Download session / profiles (.json)",
  "Import (.json)",
  "Calculate trajectory",
  "Reset inputs",
  "Clear session",
];

test("main page header has brand left and centered Help, Source on GitHub, and State Machine Logic", () => {
  const header = html.slice(html.indexOf('<header class="banner">'), html.indexOf("</header>"));
  assert.match(header, /<h1>Trajectory calculator<\/h1>/);
  assert.match(header, /class="banner-brand"/);
  assert.match(header, /id="headerDisclaimer"/);
  const helpAt = header.indexOf(">Help<");
  const githubAt = header.indexOf("Source on GitHub");
  const smlAt = header.indexOf("State Machine Logic");
  assert.ok(helpAt > 0 && githubAt > helpAt && smlAt > githubAt);
  assert.match(header, /id="helpLink"[^>]*href="#help"/);
  assert.match(css, /\.banner-row/);
  assert.match(css, /grid-template-columns:\s*1fr auto 1fr/);
  assert.match(css, /\.banner-links/);
  assert.match(css, /\.banner-link\.on/);
  assert.match(html, /class="banner-row"/);
  assert.match(html, /id="headerDisclaimer"/);
});

test("Help stays an in-document view and keeps the same header", () => {
  assert.match(html, /id="calculator-view"/);
  assert.match(html, /id="help-panel"/);
  assert.match(html, /id="inputs-panel"/);
  assert.equal(html.includes("help.html"), false);
  assert.equal(html.includes('href="/help"'), false);
  assert.match(html, /Back to calculator/);
  assert.match(html, /href="#calculator-view"/);
  assert.equal(html.includes('href="#calculator"'), false);
  assert.match(app, /hashchange/);
  assert.match(app, /isHelpHash/);
  assert.match(app, /lastHelpView !== view/);
  assert.match(html, /class="help-toc"/);
  assert.match(html, /href="#help-privacy"/);
  const headerCount = html.split('<header class="banner">').length - 1;
  assert.equal(headerCount, 1);
});

test("GitHub control is a live repository link", () => {
  assert.match(html, /id="githubLink"/);
  assert.match(html, /Source on GitHub/);
  assert.equal(html.includes("Coming soon"), false);
  assert.equal(html.includes("githubPlaceholder"), false);
  assert.equal(html.includes("public source is not published yet"), false);
  assert.match(html, /id="githubLink"[^>]*href="https:\/\/github\.com\/statemachinelogic\/BallisticsApp"[^>]*target="_blank"[^>]*rel="noreferrer"/);
  assert.equal(html.includes('href="#"'), false);
  assert.equal(/href="[^"]*TODO/i.test(html), false);
  assert.equal(app.includes("githubPlaceholder"), false);
  assert.match(html, /source repository on GitHub/);
});

test("State Machine Logic uses the locked homepage URL", () => {
  assert.match(html, /id="smlLink"[^>]*href="https:\/\/www\.statemachinelogicllc\.com"[^>]*target="_blank"[^>]*rel="noreferrer"/);
  assert.equal(html.includes("https://statemachinelogicllc.com"), false);
});

test("help view covers every input group, outputs, import and export, and privacy", () => {
  const help = html.slice(html.indexOf('id="help-panel"'), html.indexOf("</main>"));
  for (const heading of [
    "Privacy",
    "Quick start",
    "Units",
    "Rifle, sight, and zero",
    "Bullet and load",
    "Shot and table",
    "Wind",
    "Atmosphere",
    "Location and weather",
    "Truing",
    "Advanced physics (ELR)",
    "Calculate, Reset inputs, and Clear session",
    "Outputs",
    "Load comparison",
    "Saved profiles and session JSON import/export",
    "Range-card, target-card, and pocket exports",
    "What the model includes and omits",
  ]) {
    assert.match(help, new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  for (const label of INPUT_LABELS) {
    assert.match(help, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), label);
  }
  assert.match(help, /not a firing solution/);
  assert.match(help, /KPI strip/);
  assert.match(help, /Trajectory curve tab/);
  assert.match(help, /Target impact/);
  assert.match(help, /IDPA or USPSA silhouette/);
  assert.match(help, /IDPA \(44\.1 × 76\.2 cm\)/);
  assert.match(help, /USPSA \(45 × 75 cm\)/);
  assert.equal(help.includes("IPSC"), false);
  assert.match(help, /Target impact plots Load A only/);
  assert.match(help, /Group size defaults to Off/);
  assert.match(help, /1, 2, or 3 MOA/);
  assert.match(help, /Centerline \(vertical only\)/);
  assert.match(help, /Include wind drift/);
  assert.match(help, /Print target card/);
  assert.match(help, /Download target SVG/);
  assert.match(help, /Download target PNG/);
  assert.match(help, /TargetImpact/);
  assert.match(help, /Target Impact summary/);
  assert.match(help, /Load B minus Load A/);
  assert.match(help, /ballistics-session-Ridge-308-v1\.json/);
  assert.match(help, /saved profile names/);
  assert.match(help, /_\+N/);
  assert.match(help, /Unusable names are cleaned for a filename/);
  assert.match(help, /status line shows the saved filename/);
  assert.match(help, /ballistics-session-v1\.json/);
  assert.match(help, /256 KB/);
  assert.match(help, /Read the KPI strip, chart, Target impact, and range table/);
  assert.match(help, /Omit precise coordinates, keep place name/);
  assert.match(help, /Omit location entirely/);
});

test("privacy copy still states in-memory session, no account, no analytics, Open-Meteo, and default export omission", () => {
  assert.match(html, /stay in memory for this session only/);
  assert.match(html, /There is no account and no analytics/);
  assert.match(html, /Open-Meteo/);
  assert.match(html, /omit location and coordinates unless you uncheck the privacy boxes/);
  const help = html.slice(html.indexOf('id="help-privacy"'), html.indexOf('id="help-quick-start"'));
  assert.match(help, /in memory for this session only/);
  assert.match(help, /no account and no analytics/);
  assert.match(help, /Open-Meteo/);
  assert.match(help, /referrerPolicy: no-referrer/);
  assert.match(help, /credentials: omit/);
  assert.match(help, /ballistics\.v1\.\*/);
  assert.match(help, /does not send the current session anywhere/);
  assert.match(help, /Print target card, target image downloads, and range-card exports omit location and coordinates unless you uncheck the privacy boxes/);
  assert.match(html, /id="omitCoordinates"[^>]*checked/);
  assert.match(html, /id="omitLocation"[^>]*checked/);
});

test("calculator shell markers remain so help cannot replace the cached app shell", () => {
  assert.match(html, /id="inputs-panel"/);
  assert.match(html, /Trajectory calculator/);
  assert.match(sw, /id="inputs-panel"/);
  assert.match(sw, /Trajectory calculator/);
  assert.match(sw, /cache\.put\("\.\/index\.html", copy\)/);
  assert.equal(sw.includes("help.html"), false);
  assert.equal(PRECACHE_URLS.includes("./help.html"), false);
});

test("service-worker cache version matches and every precache URL exists", () => {
  assert.equal(CACHE_VERSION, "ballistics-static-v2.0.33");
  assert.match(sw, /ballistics-static-v2\.0\.33/);
  assert.match(pwa, /ballistics-static-v2\.0\.33/);
  assert.equal(sw.includes("ballistics-static-v2.0.32"), false);
  assert.equal(pwa.includes("ballistics-static-v2.0.32"), false);
  assert.equal(PRECACHE_URLS.includes("./js/table-scroll.js"), true);
  assert.equal(PRECACHE_URLS.includes("./js/help-view.js"), true);
  assert.equal(PRECACHE_URLS.includes("./js/target-impact.js"), true);
  assert.equal(PRECACHE_URLS.includes("./js/target-card.js"), true);
  for (const url of PRECACHE_URLS) {
    if (url === "./") continue;
    assert.equal(fs.existsSync(new URL(`../${url.replace("./", "")}`, import.meta.url)), true, url);
  }
});

test("print CSS hides the banner and prints Help when that view is open", () => {
  const print = css.slice(css.indexOf("@media print"));
  assert.match(print, /\.banner/);
  assert.match(print, /body\.help-open #help-panel \{ display: block !important; \}/);
  assert.match(print, /body\.printing-target-card #targetCardPrint/);
  assert.match(print, /body\.print-pocket #pocketPreview/);
  assert.match(print, /\.target-card-status/);
  assert.match(print, /#exportStatus/);
  assert.match(print, /max-height:\s*4\.25in/);
  assert.match(print, /grid-template-columns:\s*1fr 1fr !important/);
  assert.match(print, /padding:\s*0\.05rem 0\.12rem/);
  assert.match(print, /\.target-print-card \.disclaimer/);
  assert.match(app, /afterprint/);
  assert.match(app, /printing-target-card/);
  assert.match(css, /@media \(max-width: 980px\)/);
  assert.match(css, /flex-wrap:\s*wrap/);
  assert.match(css, /\.banner-link:hover/);
  assert.match(css, /\.banner-link:focus-visible/);
});

function fakeClassList() {
  const names = new Set();
  return {
    toggle(name, on) {
      if (on) names.add(name);
      else names.delete(name);
    },
    add(name) { names.add(name); },
    remove(name) { names.delete(name); },
    contains(name) { return names.has(name); },
  };
}

function fakeHelpDom() {
  const helpHeading = { focused: false, focus() { this.focused = true; } };
  const inputsHeading = { focused: false, focus() { this.focused = true; } };
  const privacy = {
    scrolled: false,
    scrollIntoView() { this.scrolled = true; },
  };
  const helpLink = {
    classList: fakeClassList(),
    attrs: {},
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; },
  };
  const els = {
    "calculator-view": { hidden: false },
    "help-panel": {
      hidden: true,
      querySelector(selector) { return selector === "h2" ? helpHeading : null; },
    },
    helpLink,
    "help-privacy": privacy,
  };
  const scrolls = [];
  return {
    els,
    helpHeading,
    inputsHeading,
    privacy,
    helpLink,
    scrolls,
    body: { classList: fakeClassList() },
    getElementById(id) { return els[id] || null; },
    querySelector(selector) { return selector === "#inputs-panel h2" ? inputsHeading : null; },
  };
}

test("isHelpHash matches #help and #help-* only", () => {
  assert.equal(isHelpHash("#help"), true);
  assert.equal(isHelpHash("#help-privacy"), true);
  assert.equal(isHelpHash("#calculator-view"), false);
  assert.equal(isHelpHash(""), false);
  assert.equal(isHelpHash("#calculator"), false);
  assert.equal(isHelpSectionHash("#help-privacy"), true);
  assert.equal(isHelpSectionHash("#help"), false);
});

test("view toggling shows Help, focuses headings, and keeps section scroll for #help-*", () => {
  const doc = fakeHelpDom();
  applyHelpView(doc, isHelpHash("#help"), {
    hash: "#help",
    focus: true,
    scrollTo: (x, y) => doc.scrolls.push([x, y]),
  });
  assert.equal(doc.els["help-panel"].hidden, false);
  assert.equal(doc.els["calculator-view"].hidden, true);
  assert.equal(doc.helpLink.classList.contains("on"), true);
  assert.equal(doc.helpLink.attrs["aria-current"], "page");
  assert.equal(doc.body.classList.contains("help-open"), true);
  assert.equal(doc.helpHeading.focused, true);
  assert.deepEqual(doc.scrolls, [[0, 0]]);

  doc.helpHeading.focused = false;
  applyHelpView(doc, isHelpHash("#help-privacy"), {
    hash: "#help-privacy",
    focus: true,
    scrollTo: (x, y) => doc.scrolls.push([x, y]),
  });
  assert.equal(doc.els["help-panel"].hidden, false);
  assert.equal(doc.privacy.scrolled, true);
  assert.equal(doc.helpHeading.focused, false);
  assert.deepEqual(doc.scrolls, [[0, 0]]);

  applyHelpView(doc, isHelpHash("#calculator-view"), {
    hash: "#calculator-view",
    focus: true,
    scrollTo: (x, y) => doc.scrolls.push([x, y]),
  });
  assert.equal(doc.els["help-panel"].hidden, true);
  assert.equal(doc.els["calculator-view"].hidden, false);
  assert.equal(doc.helpLink.classList.contains("on"), false);
  assert.equal(doc.helpLink.attrs["aria-current"], undefined);
  assert.equal(doc.body.classList.contains("help-open"), false);
  assert.equal(doc.inputsHeading.focused, true);
  assert.deepEqual(doc.scrolls, [[0, 0], [0, 0]]);
});

test("Import help keeps a single unchanged-session sentence", () => {
  const help = html.slice(html.indexOf('id="help-profiles"'), html.indexOf('id="help-export"'));
  const matches = help.match(/leaves the current session unchanged/g) || [];
  assert.equal(matches.length, 1);
  assert.equal(help.includes("A rejected import leaves the session unchanged."), false);
});
