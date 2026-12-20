export const WEATHER_STALE_MS = 60 * 60 * 1000;
export const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
export const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
export const FETCH_PRIVACY = Object.freeze({
  referrerPolicy: "no-referrer",
  credentials: "omit",
});

export function weatherAgeMs(cache, now = Date.now()) {
  if (!cache?.fetchedAt) return null;
  return now - cache.fetchedAt;
}

export function isWeatherStale(cache, now = Date.now()) {
  const age = weatherAgeMs(cache, now);
  return age != null && age > WEATHER_STALE_MS;
}

export function formatAge(ms) {
  if (ms == null) return "";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "less than a minute ago";
  if (minutes === 1) return "1 minute ago";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
}

export function formatCoordinate(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return number.toFixed(4);
}

export function formatCoordinates(latitude, longitude) {
  const lat = formatCoordinate(latitude);
  const lon = formatCoordinate(longitude);
  if (!lat || !lon) return "";
  return `${lat}, ${lon}`;
}

export function placeSearchResultLabel(place) {
  const coordinates = formatCoordinates(place?.latitude, place?.longitude);
  return coordinates ? `${place.name} (${coordinates})` : String(place?.name || "");
}

export function selectedPlaceLabel(place) {
  if (!place) return "No place selected.";
  const coordinates = formatCoordinates(place.latitude, place.longitude);
  if (!coordinates) return "No place selected.";
  return `${place.name}: ${coordinates}`;
}

export function cachedWeatherLocation(cache) {
  const coordinates = formatCoordinates(cache?.latitude, cache?.longitude);
  if (!coordinates) return "";
  const placeName = String(cache?.placeName || "").trim();
  if (placeName && placeName !== "Entered coordinates") return `${placeName} (${coordinates})`;
  return coordinates;
}

export function weatherProvenanceForResult({ atmosphereMode, weatherCache } = {}) {
  if (atmosphereMode === "confirmed-fetch") {
    return {
      source: "fetched",
      provider: weatherCache?.provider || "",
      placeName: weatherCache?.placeName || "",
      latitude: weatherCache?.latitude,
      longitude: weatherCache?.longitude,
      fetchedAtIso: weatherCache?.fetchedAt ? new Date(weatherCache.fetchedAt).toISOString() : "",
    };
  }
  return {
    source: atmosphereMode === "icao" ? "standard" : "manual",
    provider: "",
    placeName: "",
    latitude: undefined,
    longitude: undefined,
    fetchedAtIso: "",
  };
}

export function cachedWeatherSummary(cache, now = Date.now()) {
  if (!cache) return "";
  const age = weatherAgeMs(cache, now);
  const location = cachedWeatherLocation(cache);
  const fetchedFor = location ? ` for ${location}` : "";
  return `Last fetch ${formatAge(age)} from ${cache.provider}${fetchedFor}. Observation ${cache.observationTime || "unknown"}. Elevation ${cache.elevationM ?? "unknown"} m. Weather wind ${cache.weatherWindSpeedMps} m/s from ${cache.weatherWindFromDeg}° compass, not a confirmed shooting wind. Gust ${cache.weatherGustMps ?? "n/a"} m/s.`;
}

export async function searchPlaces(query, fetchImpl = fetch) {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(query)}&count=5`;
  const response = await fetchImpl(url, FETCH_PRIVACY);
  if (!response.ok) throw new Error("Place search failed.");
  const body = await response.json();
  return (body.results || []).map((row) => ({
    name: [row.name, row.admin1, row.country].filter(Boolean).join(", "),
    latitude: row.latitude,
    longitude: row.longitude,
    elevationM: row.elevation ?? null,
  }));
}

export async function fetchWeather(latitude, longitude, fetchImpl = fetch) {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "temperature_2m,relative_humidity_2m,surface_pressure,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m",
    wind_speed_unit: "ms",
    timezone: "auto",
  });
  const response = await fetchImpl(`${FORECAST_URL}?${params}`, FETCH_PRIVACY);
  if (!response.ok) throw new Error("Weather fetch failed.");
  const body = await response.json();
  const current = body.current || {};
  return {
    provider: "Open-Meteo",
    fetchedAt: Date.now(),
    observationTime: current.time || null,
    elevationM: body.elevation ?? null,
    temperatureC: current.temperature_2m,
    humidityPercent: current.relative_humidity_2m,
    stationPressureHpa: current.surface_pressure,
    seaLevelPressureHpa: current.pressure_msl,
    weatherWindSpeedMps: current.wind_speed_10m,
    weatherWindFromDeg: current.wind_direction_10m,
    weatherGustMps: current.wind_gusts_10m,
    latitude,
    longitude,
  };
}

export function weatherFieldsForUnits(cache, units = {}) {
  if (!cache) return null;
  const tempUnit = units.tempUnit || "F";
  const pressureUnit = units.pressureUnit || "inHg";
  const altitudeUnit = units.altitudeUnit || "ft";
  const windUnit = units.windUnit || "mph";

  const temperature = tempUnit === "C"
    ? cache.temperatureC
    : (cache.temperatureC * 9) / 5 + 32;

  let pressure = cache.stationPressureHpa;
  if (pressureUnit === "inHg") pressure = cache.stationPressureHpa / 33.86389;
  else if (pressureUnit === "psi") pressure = cache.stationPressureHpa / 68.94757;

  const altitudeM = cache.elevationM ?? 0;
  const altitude = altitudeUnit === "m" ? altitudeM : altitudeM / 0.3048;

  let windSpeed = cache.weatherWindSpeedMps;
  if (windUnit === "mph") windSpeed = cache.weatherWindSpeedMps / 0.44704;
  else if (windUnit === "kmh") windSpeed = cache.weatherWindSpeedMps * 3.6;
  else if (windUnit === "knots") windSpeed = cache.weatherWindSpeedMps / 0.514444;

  return {
    temperature: Number(Number(temperature).toFixed(tempUnit === "C" ? 1 : 1)),
    pressure: Number(Number(pressure).toFixed(pressureUnit === "hPa" ? 1 : 2)),
    pressureType: "station",
    humidity: cache.humidityPercent,
    altitude: Number(Number(altitude).toFixed(altitudeUnit === "m" ? 0 : 0)),
    windSpeed: Number(Number(windSpeed).toFixed(1)),
    windFromCompassDeg: cache.weatherWindFromDeg,
    elevationM: cache.elevationM,
  };
}

export function relativeWindFromCompass(compassFromDeg, azimuthDeg) {
  if (!Number.isFinite(compassFromDeg) || !Number.isFinite(azimuthDeg)) return null;
  return ((compassFromDeg - azimuthDeg) % 360 + 360) % 360;
}

export function localWeatherStatus(cache, extras = {}) {
  if (!cache) return "No local weather fill yet.";
  const when = cache.observationTime || new Date(cache.fetchedAt).toISOString();
  const elev = cache.elevationM == null ? "unknown" : `${cache.elevationM} m`;
  const wind = Number.isFinite(cache.weatherWindSpeedMps)
    ? `${cache.weatherWindSpeedMps} m/s from ${cache.weatherWindFromDeg}° compass`
    : "wind unavailable";
  const filled = extras.filledAt ? ` Filled ${extras.filledAt}.` : "";
  return `Local weather from ${cache.provider} at ${when}. Elevation ${elev}. Weather wind ${wind}, not a confirmed shooting wind.${filled} Fields stay editable.`;
}

function cleanFailureDetail(detail = "") {
  return String(detail || "")
    .replace(/^Weather fetch failed(?:\.|\s*[—-])\s*/i, "")
    .replace(/^Local weather fill failed(?:\.|\s*[—-])\s*/i, "")
    .replace(/\s*Manual weather and ICAO standard remain available\.?/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/, "");
}

export function weatherFailureKeepDetail(cache) {
  return cache
    ? "Last confirmed or cached values were kept. ICAO standard was not substituted."
    : "Current atmosphere inputs were kept. ICAO standard was not substituted.";
}

export function outOfRangeCoordinateMessage(cache) {
  return `Latitude must be between -90 and 90, and longitude between -180 and 180. ${weatherFailureKeepDetail(cache)}`;
}

export function selectedPlaceFromCoordinates(latitudeText, longitudeText) {
  const latRaw = String(latitudeText ?? "").trim();
  const lonRaw = String(longitudeText ?? "").trim();
  if (latRaw === "" || lonRaw === "") {
    return { label: "No place selected.", place: null };
  }
  const latitude = Number(latRaw);
  const longitude = Number(lonRaw);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return { label: "No place selected.", place: null };
  }
  const place = { name: "Entered coordinates", latitude, longitude };
  return {
    label: selectedPlaceLabel(place),
    place,
  };
}

export function weatherFetchFailureMessage(detail = "") {
  const cleaned = cleanFailureDetail(detail);
  if (!cleaned) return "Weather fetch failed — manual weather and ICAO standard remain available.";
  const detailText = cleaned.charAt(0).toLowerCase() + cleaned.slice(1);
  return `Weather fetch failed — ${detailText}. Manual weather and ICAO standard remain available.`;
}

export function weatherFillFailureMessage(kind, detail = "") {
  if (kind === "offline") {
    return "No network is available, so local weather was not filled. Enter atmosphere values manually or use ICAO standard.";
  }
  if (kind === "denied") {
    return "Device location was not granted. Local weather was not filled. Search a place or enter atmosphere values manually.";
  }
  if (kind === "unsupported") {
    return "This browser does not provide device location. Local weather was not filled.";
  }
  const cleaned = cleanFailureDetail(detail);
  if (!cleaned) return "Local weather fill failed — manual weather and ICAO standard remain available.";
  const detailText = cleaned.charAt(0).toLowerCase() + cleaned.slice(1);
  return `Local weather fill failed — ${detailText}. Manual weather and ICAO standard remain available.`;
}

export function localWeatherFillOutcome({ fetchError, cache, previousFetchedAt, filledAt } = {}) {
  if (fetchError) return weatherFillFailureMessage("api", fetchError);
  if (!cache || cache.fetchedAt === previousFetchedAt) {
    return weatherFillFailureMessage("api", "The local weather request did not complete.");
  }
  return `${localWeatherStatus(cache, { filledAt })} Confirm or edit the fetched weather before calculating. Weather wind is not a confirmed shooting wind.`;
}

export function joinWeatherStatus(error, cached) {
  if (!error) return cached || "";
  if (!cached) return error;
  const left = /[.!?]$/.test(error) ? error : `${error}.`;
  return `${left} ${cached}`;
}

export function failedFetchKeepsLast(previousConfirmed, previousCache) {
  return {
    atmosphereMode: previousConfirmed?.atmosphereMode || "manual",
    confirmed: previousConfirmed || null,
    cache: previousCache || null,
    switchedToIcao: false,
  };
}

export function localWeatherFillPlaceState({
  fetchError,
  devicePlace,
  previous = {},
} = {}) {
  if (fetchError || !devicePlace) {
    return {
      selectedPlace: previous.selectedPlace || null,
      latitude: previous.latitude ?? "",
      longitude: previous.longitude ?? "",
      recentPlaces: previous.recentPlaces || [],
    };
  }
  const recentPlaces = (previous.recentPlaces || []).filter((place) => place.name !== devicePlace.name);
  return {
    selectedPlace: devicePlace,
    latitude: String(devicePlace.latitude),
    longitude: String(devicePlace.longitude),
    recentPlaces: [devicePlace, ...recentPlaces],
  };
}
