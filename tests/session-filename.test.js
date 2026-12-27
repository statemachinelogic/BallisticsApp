import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  MAX_SESSION_FILENAME_BYTES,
  MAX_SESSION_FILENAME_LENGTH,
  SESSION_DOWNLOAD_FALLBACK,
  sanitizeSessionFilenamePart,
  sessionDownloadFilename,
} from "../js/session-file.js";

function unicodeLength(text) {
  return Array.from(text).length;
}

function utf8ByteLength(text) {
  return new TextEncoder().encode(text).length;
}

function hasLoneSurrogate(text) {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

test("one saved profile name becomes a recognizable session filename", () => {
  assert.equal(
    sessionDownloadFilename([{ name: "Ridge 308" }]),
    "ballistics-session-Ridge-308-v1.json",
  );
});

test("several profile names stay in saved order", () => {
  assert.equal(
    sessionDownloadFilename([{ name: "Ridge 308" }, { name: "Creek 6.5" }]),
    "ballistics-session-Ridge-308_Creek-6.5-v1.json",
  );
  assert.equal(
    sessionDownloadFilename([{ name: "Creek 6.5" }, { name: "Ridge 308" }]),
    "ballistics-session-Creek-6.5_Ridge-308-v1.json",
  );
});

test("unsafe filename characters are sanitized", () => {
  assert.equal(sanitizeSessionFilenamePart('Ridge/308:*?"<>|\\name'), "Ridge-308-name");
  assert.equal(sanitizeSessionFilenamePart("  Ridge   308  "), "Ridge-308");
  assert.equal(sanitizeSessionFilenamePart("..Ridge 308.."), "Ridge-308");
  assert.equal(sanitizeSessionFilenamePart("CON"), "profile-CON");
  assert.equal(
    sessionDownloadFilename([{ name: 'Creek\\6.5:*?"<>|' }]),
    "ballistics-session-Creek-6.5-v1.json",
  );
  assert.equal(
    sessionDownloadFilename([{ name: "NUL" }]),
    "ballistics-session-profile-NUL-v1.json",
  );
});

test("empty or missing profiles fall back to the default session filename", () => {
  assert.equal(sessionDownloadFilename([]), SESSION_DOWNLOAD_FALLBACK);
  assert.equal(sessionDownloadFilename(null), SESSION_DOWNLOAD_FALLBACK);
  assert.equal(sessionDownloadFilename(undefined), SESSION_DOWNLOAD_FALLBACK);
  assert.equal(sessionDownloadFilename([{}]), SESSION_DOWNLOAD_FALLBACK);
  assert.equal(sessionDownloadFilename([{ name: "" }]), SESSION_DOWNLOAD_FALLBACK);
  assert.equal(sessionDownloadFilename([{ name: "   " }]), SESSION_DOWNLOAD_FALLBACK);
});

test("names that sanitize to nothing fall back to the default session filename", () => {
  assert.equal(sanitizeSessionFilenamePart("???"), "");
  assert.equal(sanitizeSessionFilenamePart("..."), "");
  assert.equal(sanitizeSessionFilenamePart("\u0000\u0001"), "");
  assert.equal(sessionDownloadFilename([{ name: "???" }]), SESSION_DOWNLOAD_FALLBACK);
  assert.equal(sessionDownloadFilename([{ name: "***" }, { name: "|||" }]), SESSION_DOWNLOAD_FALLBACK);
});

test("duplicate profile names stay readable and a long list is capped", () => {
  assert.equal(
    sessionDownloadFilename([{ name: "Ridge 308" }, { name: "Ridge 308" }]),
    "ballistics-session-Ridge-308_Ridge-308-v1.json",
  );
  const many = Array.from({ length: 12 }, (_, index) => ({ name: `Very Long Profile Name ${index + 1}` }));
  const filename = sessionDownloadFilename(many);
  assert.ok(filename.startsWith("ballistics-session-"));
  assert.ok(filename.endsWith("-v1.json"));
  assert.ok(unicodeLength(filename) <= MAX_SESSION_FILENAME_LENGTH);
  assert.ok(utf8ByteLength(filename) <= MAX_SESSION_FILENAME_BYTES);
  assert.match(filename, /Very-Long-Profile-Name-1/);
  assert.match(filename, /\+\d+/);
});

test("emoji truncation keeps whole characters and never leaves a lone surrogate", () => {
  const filename = sessionDownloadFilename([
    { name: "R".repeat(80) },
    { name: `${"A".repeat(11)}😀BBBB` },
  ]);
  assert.equal(hasLoneSurrogate(filename), false);
  assert.equal(filename.includes("\uFFFD"), false);
  assert.ok(unicodeLength(filename) <= MAX_SESSION_FILENAME_LENGTH);
  assert.ok(utf8ByteLength(filename) <= MAX_SESSION_FILENAME_BYTES);
  assert.equal(filename.includes("😀"), true);
  assert.equal([...filename].includes("😀"), true);
  assert.match(filename, /^ballistics-session-R{80}_A{11}😀/);
});

test("zero-width and bidi format characters are stripped before fallback", () => {
  assert.equal(sanitizeSessionFilenamePart("Ridge\u200B308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\u200C308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\u200D308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\u200E308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\u200F308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\u202A308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\u202E308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\u2060308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\u2066308"), "Ridge308");
  assert.equal(sanitizeSessionFilenamePart("Ridge\uFEFF308"), "Ridge-308");
  assert.equal(sanitizeSessionFilenamePart("\u200B\u200E\u202E"), "");
  assert.equal(sessionDownloadFilename([{ name: "\u200B\u202E" }]), SESSION_DOWNLOAD_FALLBACK);
  assert.equal(
    sessionDownloadFilename([{ name: "Ridge\u200B 308" }]),
    "ballistics-session-Ridge-308-v1.json",
  );
});

test("long CJK names stay within the 255-byte filename cap", () => {
  const filename = sessionDownloadFilename([{ name: "汉".repeat(80) }]);
  assert.equal(filename.startsWith("ballistics-session-"), true);
  assert.equal(filename.endsWith("-v1.json"), true);
  assert.ok(unicodeLength(filename) <= MAX_SESSION_FILENAME_LENGTH);
  assert.ok(utf8ByteLength(filename) <= MAX_SESSION_FILENAME_BYTES);
  assert.equal(hasLoneSurrogate(filename), false);
  assert.match(filename, /汉/);
  const twoNames = sessionDownloadFilename([{ name: "汉".repeat(40) }, { name: "字".repeat(40) }]);
  assert.ok(utf8ByteLength(twoNames) <= MAX_SESSION_FILENAME_BYTES);
  assert.ok(unicodeLength(twoNames) <= MAX_SESSION_FILENAME_LENGTH);
});

test("download status and Help mention the written filename and truncation suffix", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const downloadFn = app.slice(app.indexOf("function downloadSessionFile()"), app.indexOf("async function onImportSessionFile"));
  const help = html.slice(html.indexOf('id="help-profiles"'), html.indexOf('id="help-export"'));
  assert.match(downloadFn, /Session JSON created on this device as \$\{filename\}/);
  assert.match(help, /_\+N/);
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(css, /#sessionStatus\s*\{\s*overflow-wrap:\s*anywhere;\s*\}/);
});

test("session download uses stored profile names and leaves other export filenames unchanged", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /sessionDownloadFilename\(payload\.profiles\)/);
  assert.equal(app.includes('downloadBlob("ballistics-session-v1.json"'), false);
  const downloadFn = app.slice(app.indexOf("function downloadSessionFile()"), app.indexOf("async function onImportSessionFile"));
  assert.equal(downloadFn.includes("profileName"), false);
  assert.match(downloadFn, /payload\.profiles/);
  assert.match(downloadFn, /sessionStatus/);
  assert.match(downloadFn, /as \$\{filename\}/);
  assert.match(app, /downloadBlob\("range-card\.csv"/);
  assert.match(app, /downloadBlob\("range-card\.pdf"/);
  assert.match(app, /downloadBlob\("range-card\.xlsx"/);
  assert.match(app, /downloadBlob\("range-card\.png"/);
  assert.match(app, /downloadBlob\("pocket-dope\.svg"/);
  assert.match(app, /downloadBlob\("pocket-dope\.png"/);
});
