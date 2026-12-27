import { profileHasUnits, profileBcReference } from "./profiles.js";
import { profileIsValid } from "./storage.js";
import { ALLOWED_FORM_FIELDS, CHECKBOX_FORM_FIELDS, isBlockedKey, pickAllowedFormFields } from "./form-apply.js";

export const SESSION_APP_ID = "ballistics-calculator";
export const SESSION_SCHEMA_VERSION = 1;
export const MAX_IMPORT_BYTES = 256 * 1024;
export const MAX_PROFILES = 50;
export const MAX_NAME_LENGTH = 80;
export const MAX_FIELD_LENGTH = 80;
export const SESSION_DOWNLOAD_FALLBACK = "ballistics-session-v1.json";
export const MAX_SESSION_FILENAME_LENGTH = 120;
export const MAX_SESSION_FILENAME_BYTES = 255;

const SESSION_DOWNLOAD_PREFIX = "ballistics-session-";
const SESSION_DOWNLOAD_SUFFIX = "-v1.json";
const WINDOWS_RESERVED_NAMES = new Set([
  "CON", "PRN", "AUX", "NUL",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);

export const PROFILE_FIELDS = [
  "id",
  "name",
  "rifleName",
  "ammunitionName",
  "caliber",
  "weight",
  "bc",
  "mv",
  "dragModel",
  "sightHeight",
  "zeroRange",
  "zeroHeight",
  "bcReference",
  "units",
];

export const PROFILE_UNIT_FIELDS = [
  "distanceUnit",
  "sightUnit",
  "caliberUnit",
  "weightUnit",
  "velocityUnit",
];

export const TRUING_FIELDS = [
  "solveFor",
  "originalLabel",
  "truedLabel",
  "originalValue",
  "truedValue",
  "observedRange",
  "observedDrop",
  "dropUnit",
  "distanceUnit",
];

const FORM_ENUMS = {
  distanceUnit: new Set(["yd", "ft", "m"]),
  angularUnit: new Set(["MOA", "MIL"]),
  velocityUnit: new Set(["fps", "mps"]),
  weightUnit: new Set(["gr", "g"]),
  caliberUnit: new Set(["in", "mm"]),
  sightUnit: new Set(["in", "cm"]),
  tempUnit: new Set(["F", "C"]),
  pressureUnit: new Set(["inHg", "hPa", "psi"]),
  windUnit: new Set(["mph", "mps", "kmh", "knots"]),
  energyUnit: new Set(["ftlbf", "J"]),
  altitudeUnit: new Set(["ft", "m"]),
  dragModel: new Set(["G1", "G7"]),
  bcReference: new Set(["icao", "asm"]),
  distanceBasis: new Set(["los", "horizontal"]),
  atmosphereMode: new Set(["icao", "manual", "confirmed-fetch", "fetched-unconfirmed"]),
  pressureType: new Set(["station", "sea-level"]),
  twistUnit: new Set(["in", "mm"]),
  twistDirection: new Set(["left", "right"]),
  clickValue: new Set(["0.25", "0.125", "0.5", "0.1", "0.05"]),
  loadPreset: new Set(["", "22lr", "223-77", "308-175", "65cm-140", "300blk-220", "338-300"]),
};

const FORM_STRING_FIELDS = new Set(["rifleName", "ammunitionName"]);

const TOP_LEVEL_FIELDS = new Set([
  "app",
  "schemaVersion",
  "exportedAt",
  "form",
  "profiles",
  "truingProvenance",
]);

function fail(error) {
  return { ok: false, error };
}

export function parseJsonSafe(text) {
  return JSON.parse(text, (key, value) => {
    if (isBlockedKey(key)) return undefined;
    return value;
  });
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasBlockedOwnKey(value) {
  if (!value || typeof value !== "object") return false;
  return Object.getOwnPropertyNames(value).some((key) => isBlockedKey(key));
}

function copyAllowlisted(source, allowed) {
  const out = Object.create(null);
  if (!isPlainObject(source)) return out;
  for (const key of allowed) {
    if (isBlockedKey(key)) continue;
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    out[key] = source[key];
  }
  return out;
}

function asFormString(value) {
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return String(value);
  }
  if (typeof value === "string") return value;
  return null;
}

function validateFormField(key, raw) {
  if (CHECKBOX_FORM_FIELDS.has(key)) {
    if (typeof raw === "boolean") return { ok: true, value: raw };
    if (raw === "true" || raw === "false") return { ok: true, value: raw === "true" };
    return { ok: false };
  }
  const text = asFormString(raw);
  if (text == null) return { ok: false };
  if (text.length > MAX_FIELD_LENGTH) return { ok: false };
  if (FORM_STRING_FIELDS.has(key)) return { ok: true, value: text };
  if (FORM_ENUMS[key]) {
    if (!FORM_ENUMS[key].has(text)) return { ok: false };
    return { ok: true, value: text };
  }
  if (text === "") return { ok: true, value: "" };
  if (!Number.isFinite(Number(text))) return { ok: false };
  return { ok: true, value: text };
}

function sanitizeForm(form) {
  if (form == null) return { ok: true, form: Object.create(null) };
  if (!isPlainObject(form) || hasBlockedOwnKey(form)) {
    return fail("The session file form data is invalid.");
  }
  const picked = pickAllowedFormFields(form);
  const clean = Object.create(null);
  for (const [key, raw] of Object.entries(picked)) {
    const checked = validateFormField(key, raw);
    if (!checked.ok) return fail(`The session file has an invalid value for ${key}.`);
    clean[key] = checked.value;
  }
  if (clean.atmosphereMode === "confirmed-fetch" || clean.atmosphereMode === "fetched-unconfirmed") {
    clean.atmosphereMode = "manual";
  }
  return { ok: true, form: clean };
}

function sanitizeUnits(units) {
  if (!isPlainObject(units) || hasBlockedOwnKey(units)) return null;
  const clean = Object.create(null);
  for (const key of PROFILE_UNIT_FIELDS) {
    const text = asFormString(units[key]);
    if (text == null || !FORM_ENUMS[key]?.has(text)) return null;
    clean[key] = text;
  }
  return clean;
}

function sanitizeProfile(profile, index) {
  if (!isPlainObject(profile) || hasBlockedOwnKey(profile)) {
    return fail(`Profile ${index + 1} is invalid.`);
  }
  const copied = copyAllowlisted(profile, PROFILE_FIELDS);
  const name = asFormString(copied.name);
  if (name == null || name.trim() === "" || name.length > MAX_NAME_LENGTH) {
    return fail(`Profile ${index + 1} needs a name of 80 characters or fewer.`);
  }
  const units = sanitizeUnits(copied.units);
  if (!units) return fail(`Profile ${index + 1} is missing valid units.`);
  const clean = {
    id: asFormString(copied.id) || `imported-${index + 1}`,
    name: name.trim(),
    rifleName: asFormString(copied.rifleName) ?? "",
    ammunitionName: asFormString(copied.ammunitionName) ?? "",
    caliber: asFormString(copied.caliber),
    weight: asFormString(copied.weight),
    bc: asFormString(copied.bc),
    mv: asFormString(copied.mv),
    dragModel: asFormString(copied.dragModel),
    sightHeight: asFormString(copied.sightHeight),
    zeroRange: asFormString(copied.zeroRange),
    zeroHeight: asFormString(copied.zeroHeight) ?? "0",
    bcReference: profileBcReference({ bcReference: asFormString(copied.bcReference) || "icao" }),
    units,
  };
  if (clean.rifleName.length > MAX_NAME_LENGTH || clean.ammunitionName.length > MAX_NAME_LENGTH) {
    return fail(`Profile ${index + 1} has a name that is too long.`);
  }
  if (!profileIsValid(clean) || !profileHasUnits(clean)) {
    return fail(`Profile ${index + 1} is incomplete or invalid.`);
  }
  return { ok: true, profile: clean };
}

function sanitizeTruing(value) {
  if (value == null) return { ok: true, value: null };
  if (!isPlainObject(value) || hasBlockedOwnKey(value)) {
    return fail("The session file truing record is invalid.");
  }
  const allowed = new Set(TRUING_FIELDS);
  const clean = {};
  for (const key of Object.keys(value)) {
    if (isBlockedKey(key) || !allowed.has(key)) {
      return fail("The session file truing record contains unexpected fields.");
    }
    const item = value[key];
    if (item == null || typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
      if (typeof item === "string" && item.length > 200) return fail("The session file truing record is invalid.");
      clean[key] = item;
      continue;
    }
    return fail("The session file truing record is invalid.");
  }
  if (clean.solveFor != null && clean.solveFor !== "mv" && clean.solveFor !== "bc") {
    return fail("The session file truing record is invalid.");
  }
  return { ok: true, value: clean };
}

export function exportableForm(form) {
  const picked = pickAllowedFormFields(form || {});
  const clean = Object.create(null);
  for (const key of ALLOWED_FORM_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(picked, key)) continue;
    clean[key] = picked[key];
  }
  return clean;
}

const UTF8_ENCODER = new TextEncoder();

function unicodeChars(text) {
  return Array.from(text);
}

function unicodeLength(text) {
  return unicodeChars(text).length;
}

function utf8ByteLength(text) {
  return UTF8_ENCODER.encode(text).length;
}

function sessionFilenameFits(filename) {
  return unicodeLength(filename) <= MAX_SESSION_FILENAME_LENGTH
    && utf8ByteLength(filename) <= MAX_SESSION_FILENAME_BYTES;
}

export function sanitizeSessionFilenamePart(name) {
  if (typeof name !== "string") return "";
  let text = name.replace(/[\u0000-\u001f\u007f]/g, "");
  text = text.replace(/[\\/:*?"<>|]/g, "-");
  text = text.replace(/\s+/g, "-");
  text = text.replace(/\p{Cf}/gu, "");
  text = text.replace(/-+/g, "-");
  text = text.replace(/^[.\s-]+|[.\s-]+$/g, "");
  if (!text) return "";
  if (WINDOWS_RESERVED_NAMES.has(text.toUpperCase())) return `profile-${text}`;
  return text;
}

function trimFilenamePart(text, maxChars, maxBytes) {
  if (maxChars <= 0 || maxBytes <= 0) return "";
  let out = "";
  let bytes = 0;
  for (const character of unicodeChars(text)) {
    const nextBytes = utf8ByteLength(character);
    if (unicodeLength(out) + 1 > maxChars || bytes + nextBytes > maxBytes) break;
    out += character;
    bytes += nextBytes;
  }
  return out.replace(/[.\s-]+$/g, "");
}

export function sessionDownloadFilename(profiles) {
  const parts = [];
  if (Array.isArray(profiles)) {
    for (const profile of profiles) {
      const part = sanitizeSessionFilenamePart(profile && typeof profile === "object" ? profile.name : "");
      if (part) parts.push(part);
    }
  }
  if (parts.length === 0) return SESSION_DOWNLOAD_FALLBACK;

  const joinedAll = parts.join("_");
  const fullName = `${SESSION_DOWNLOAD_PREFIX}${joinedAll}${SESSION_DOWNLOAD_SUFFIX}`;
  if (sessionFilenameFits(fullName)) return fullName;

  const charBudget = MAX_SESSION_FILENAME_LENGTH - unicodeLength(SESSION_DOWNLOAD_PREFIX) - unicodeLength(SESSION_DOWNLOAD_SUFFIX);
  const byteBudget = MAX_SESSION_FILENAME_BYTES - utf8ByteLength(SESSION_DOWNLOAD_PREFIX) - utf8ByteLength(SESSION_DOWNLOAD_SUFFIX);
  const included = [];
  for (let index = 0; index < parts.length; index += 1) {
    const remainingAfter = parts.length - index - 1;
    const usedText = included.length === 0 ? "" : `${included.join("_")}_`;
    const omittedMarker = remainingAfter > 0 ? `_+${remainingAfter}` : "";
    const availableChars = charBudget - unicodeLength(usedText) - unicodeLength(omittedMarker);
    const availableBytes = byteBudget - utf8ByteLength(usedText) - utf8ByteLength(omittedMarker);
    if (unicodeLength(parts[index]) <= availableChars && utf8ByteLength(parts[index]) <= availableBytes) {
      included.push(parts[index]);
      continue;
    }
    const piece = trimFilenamePart(parts[index], availableChars, availableBytes);
    if (piece) included.push(piece);
    break;
  }
  if (included.length === 0) return SESSION_DOWNLOAD_FALLBACK;
  const omitted = parts.length - included.length;
  const joined = omitted > 0 ? `${included.join("_")}_+${omitted}` : included.join("_");
  const filename = `${SESSION_DOWNLOAD_PREFIX}${joined}${SESSION_DOWNLOAD_SUFFIX}`;
  return sessionFilenameFits(filename) ? filename : SESSION_DOWNLOAD_FALLBACK;
}

export function buildSessionExport({ form, profiles, truingProvenance, exportedAt } = {}) {
  const cleanProfiles = Array.isArray(profiles)
    ? profiles.slice(0, MAX_PROFILES).map((profile, index) => {
      const sanitized = sanitizeProfile(profile, index);
      return sanitized.ok ? sanitized.profile : null;
    }).filter(Boolean)
    : [];
  return {
    app: SESSION_APP_ID,
    schemaVersion: SESSION_SCHEMA_VERSION,
    exportedAt: exportedAt || new Date().toISOString(),
    form: exportableForm(form),
    profiles: cleanProfiles,
    truingProvenance: truingProvenance && typeof truingProvenance === "object" ? sanitizeTruing(truingProvenance).value : null,
  };
}

export function parseSessionImport(text, { byteLength } = {}) {
  const size = byteLength == null ? new TextEncoder().encode(String(text ?? "")).length : Number(byteLength);
  if (!Number.isFinite(size) || size > MAX_IMPORT_BYTES) {
    return fail("That file is larger than 256 KB. Choose a smaller session JSON file.");
  }
  if (typeof text !== "string" || text.trim() === "") {
    return fail("That file is empty or could not be read as JSON.");
  }
  if (/"(?:__proto__|constructor|prototype)"\s*:/.test(text)) {
    return fail("That session file contains blocked keys. The current session was left unchanged.");
  }
  let parsed;
  try {
    parsed = parseJsonSafe(text);
  } catch {
    return fail("That file is not valid JSON. The current session was left unchanged.");
  }
  if (!isPlainObject(parsed) || hasBlockedOwnKey(parsed)) {
    return fail("That session file is not a valid object. The current session was left unchanged.");
  }
  for (const key of Object.keys(parsed)) {
    if (!TOP_LEVEL_FIELDS.has(key)) {
      return fail("That session file contains unexpected fields. The current session was left unchanged.");
    }
  }
  if (parsed.schemaVersion !== SESSION_SCHEMA_VERSION) {
    return fail("That session file uses an unsupported schema version.");
  }
  if (parsed.app != null && parsed.app !== SESSION_APP_ID) {
    return fail("That file is not a ballistics calculator session.");
  }
  if (parsed.profiles != null && !Array.isArray(parsed.profiles)) {
    return fail("That session file has an invalid profiles list.");
  }
  if (Array.isArray(parsed.profiles) && parsed.profiles.length > MAX_PROFILES) {
    return fail(`That session file has more than ${MAX_PROFILES} profiles.`);
  }
  const formResult = sanitizeForm(parsed.form);
  if (!formResult.ok) return formResult;
  const profiles = [];
  for (const [index, profile] of (parsed.profiles || []).entries()) {
    const sanitized = sanitizeProfile(profile, index);
    if (!sanitized.ok) return sanitized;
    profiles.push(sanitized.profile);
  }
  const truing = sanitizeTruing(parsed.truingProvenance);
  if (!truing.ok) return truing;
  return {
    ok: true,
    session: {
      app: SESSION_APP_ID,
      schemaVersion: SESSION_SCHEMA_VERSION,
      exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : "",
      form: formResult.form,
      profiles,
      truingProvenance: truing.value,
    },
  };
}

export function sessionImportErrorMessage(error) {
  return error || "That session file could not be imported. The current session was left unchanged.";
}
