export const ALLOWED_FORM_FIELDS = new Set([
  "rifleName",
  "ammunitionName",
  "distanceUnit",
  "angularUnit",
  "velocityUnit",
  "weightUnit",
  "caliberUnit",
  "sightUnit",
  "tempUnit",
  "pressureUnit",
  "windUnit",
  "energyUnit",
  "altitudeUnit",
  "zeroRange",
  "sightHeight",
  "zeroHeight",
  "caliber",
  "weight",
  "dragModel",
  "bc",
  "bcReference",
  "mv",
  "maxRange",
  "step",
  "shootingAngle",
  "distanceBasis",
  "windSpeed",
  "windDirection",
  "clickValue",
  "loadPreset",
  "atmosphereMode",
  "temperature",
  "pressure",
  "pressureType",
  "humidity",
  "altitude",
  "spinDriftEnabled",
  "twistRate",
  "twistUnit",
  "twistDirection",
  "bulletLength",
  "coriolisEnabled",
  "shooterLatitude",
  "shootingAzimuth",
]);

export const CHECKBOX_FORM_FIELDS = new Set([
  "spinDriftEnabled",
  "coriolisEnabled",
]);

const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function isBlockedKey(key) {
  return BLOCKED_KEYS.has(String(key));
}

export function pickAllowedFormFields(form) {
  const out = Object.create(null);
  if (!form || typeof form !== "object") return out;
  for (const key of ALLOWED_FORM_FIELDS) {
    if (isBlockedKey(key)) continue;
    if (!Object.prototype.hasOwnProperty.call(form, key)) continue;
    const value = form[key];
    if (value == null) continue;
    out[key] = value;
  }
  return out;
}

export function applyAllowedForm(form, getElement) {
  const picked = pickAllowedFormFields(form);
  for (const [key, value] of Object.entries(picked)) {
    const el = getElement(key);
    if (!el) continue;
    if (el.type === "checkbox" || CHECKBOX_FORM_FIELDS.has(key)) {
      el.checked = value === true || value === "true" || value === 1 || value === "1";
      continue;
    }
    if (key === "atmosphereMode" && value === "fetched-unconfirmed") {
      el.value = "confirmed-fetch";
    } else {
      el.value = String(value);
    }
  }
  return picked;
}
