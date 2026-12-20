import { profileHasUnits } from "./profiles.js";

export const LEGACY_STORAGE_PREFIX = "ballistics.v1.";

export const LEGACY_STORAGE_KEYS = [
  "ballistics.v1.inputs",
  "ballistics.v1.weatherCache",
  "ballistics.v1.recentPlaces",
  "ballistics.v1.profiles",
];

const session = {
  profiles: [],
  places: [],
};

function cloneProfile(profile) {
  if (!profile || typeof profile !== "object") return profile;
  return {
    ...profile,
    units: profile.units && typeof profile.units === "object" ? { ...profile.units } : profile.units,
  };
}

export function purgeLegacyLocalStorage(storage = globalThis.localStorage) {
  try {
    if (!storage) return { ok: true, removed: [] };
    const found = new Set(LEGACY_STORAGE_KEYS);
    if (typeof storage.length === "number" && typeof storage.key === "function") {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (typeof key === "string" && key.startsWith(LEGACY_STORAGE_PREFIX)) found.add(key);
      }
    }
    const removed = [];
    for (const key of found) {
      storage.removeItem(key);
      removed.push(key);
    }
    return { ok: true, removed };
  } catch {
    return { ok: false, removed: [] };
  }
}

export function loadPlaces() {
  return session.places.slice();
}

export function savePlaces(places) {
  session.places = Array.isArray(places) ? places.slice(0, 8) : [];
}

export function loadProfiles() {
  return { ok: true, profiles: session.profiles.map(cloneProfile) };
}

export function saveProfiles(profiles) {
  session.profiles = Array.isArray(profiles) ? profiles.map(cloneProfile) : [];
}

export function clearSessionMemory() {
  session.profiles = [];
  session.places = [];
}

export function profileIsValid(profile) {
  if (!profile || typeof profile !== "object") return false;
  if (Object.getPrototypeOf(profile) !== Object.prototype && Object.getPrototypeOf(profile) !== null) return false;
  if (!profile.id || !profile.name) return false;
  const needed = ["caliber", "weight", "bc", "mv", "sightHeight", "zeroRange"];
  if (profile.dragModel !== "G1" && profile.dragModel !== "G7") return false;
  if (profile.bcReference != null && profile.bcReference !== "icao" && profile.bcReference !== "asm" && profile.bcReference !== "metro") {
    return false;
  }
  if (!profileHasUnits(profile) && profile.units != null) return false;
  return needed.every((key) => profile[key] !== "" && profile[key] != null && Number.isFinite(Number(profile[key])));
}
