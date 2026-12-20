const KEYS = {
  inputs: "ballistics.v1.inputs",
  weather: "ballistics.v1.weatherCache",
  places: "ballistics.v1.recentPlaces",
  profiles: "ballistics.v1.profiles",
};

export function readJson(storage, key) {
  const raw = storage.getItem(key);
  if (raw == null) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, error: "corrupt", raw };
  }
}

export function loadInputs(storage) {
  const result = readJson(storage, KEYS.inputs);
  if (!result.ok) return { ok: false, corrupt: true };
  if (result.value == null) return { ok: true, value: null };
  if (typeof result.value !== "object" || result.value.schema !== 1) return { ok: false, corrupt: true };
  return { ok: true, value: result.value.form, truingProvenance: result.value.truingProvenance || null };
}

export function saveInputs(storage, form, extras = {}) {
  storage.setItem(KEYS.inputs, JSON.stringify({
    schema: 1,
    form,
    truingProvenance: extras.truingProvenance || null,
  }));
}

export function loadWeather(storage) {
  const result = readJson(storage, KEYS.weather);
  if (!result.ok) return { ok: false, corrupt: true };
  return { ok: true, value: result.value };
}

export function saveWeather(storage, cache) {
  storage.setItem(KEYS.weather, JSON.stringify(cache));
}

export function loadPlaces(storage) {
  const result = readJson(storage, KEYS.places);
  if (!result.ok || !Array.isArray(result.value)) return [];
  return result.value;
}

export function savePlaces(storage, places) {
  storage.setItem(KEYS.places, JSON.stringify(places.slice(0, 8)));
}

export function loadProfiles(storage) {
  const result = readJson(storage, KEYS.profiles);
  if (!result.ok) return { ok: false, corrupt: true, profiles: [] };
  if (result.value == null) return { ok: true, profiles: [] };
  if (!Array.isArray(result.value)) return { ok: false, corrupt: true, profiles: [] };
  return { ok: true, profiles: result.value };
}

export function saveProfiles(storage, profiles) {
  storage.setItem(KEYS.profiles, JSON.stringify(profiles));
}

export function profileIsValid(profile) {
  if (!profile || typeof profile !== "object") return false;
  if (!profile.id || !profile.name) return false;
  const needed = ["caliber", "weight", "bc", "mv", "sightHeight", "zeroRange"];
  if (profile.dragModel !== "G1" && profile.dragModel !== "G7") return false;
  return needed.every((key) => profile[key] !== "" && profile[key] != null && Number.isFinite(Number(profile[key])));
}

export function clearLocalData(storage) {
  Object.values(KEYS).forEach((key) => storage.removeItem(key));
}

export { KEYS };
