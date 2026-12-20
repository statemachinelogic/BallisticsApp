import {
  convertLength,
  convertSpeed,
  convertWeight,
  formatConverted,
} from "./form-units.js";

const UNIT_KEYS = ["distanceUnit", "sightUnit", "caliberUnit", "weightUnit", "velocityUnit"];

export function profileUnitsFromForm(form) {
  return {
    distanceUnit: form.distanceUnit,
    sightUnit: form.sightUnit,
    caliberUnit: form.caliberUnit,
    weightUnit: form.weightUnit,
    velocityUnit: form.velocityUnit,
  };
}

export function profileHasUnits(profile) {
  return Boolean(profile?.units) && UNIT_KEYS.every((key) => typeof profile.units[key] === "string" && profile.units[key] !== "");
}

export function profileBcReference(profile) {
  return profile?.bcReference === "asm" || profile?.bcReference === "metro" ? "asm" : "icao";
}

function convertField(value, converter) {
  if (value === "" || value == null) return value;
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  return formatConverted(converter(n));
}

export function convertProfileToUnits(profile, targetUnits) {
  if (!profileHasUnits(profile)) {
    return { ok: false, error: "This profile was saved without units. Save it again before loading it under a different unit set." };
  }
  const from = profile.units;
  return {
    ok: true,
    profile: {
      ...profile,
      caliber: convertField(profile.caliber, (v) => convertLength(v, from.caliberUnit, targetUnits.caliberUnit)),
      weight: convertField(profile.weight, (v) => convertWeight(v, from.weightUnit, targetUnits.weightUnit)),
      mv: convertField(profile.mv, (v) => convertSpeed(v, from.velocityUnit, targetUnits.velocityUnit)),
      sightHeight: convertField(profile.sightHeight, (v) => convertLength(v, from.sightUnit, targetUnits.sightUnit)),
      zeroHeight: convertField(profile.zeroHeight, (v) => convertLength(v, from.sightUnit, targetUnits.sightUnit)),
      zeroRange: convertField(profile.zeroRange, (v) => convertLength(v, from.distanceUnit, targetUnits.distanceUnit)),
      bcReference: profileBcReference(profile),
      units: { ...targetUnits },
    },
  };
}
