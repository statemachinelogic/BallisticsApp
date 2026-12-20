export const WEATHER_STALE_MS = 60 * 60 * 1000;
export const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
export const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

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

export async function searchPlaces(query, fetchImpl = fetch) {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(query)}&count=5`;
  const response = await fetchImpl(url);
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
  const response = await fetchImpl(`${FORECAST_URL}?${params}`);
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

export function failedFetchKeepsLast(previousConfirmed, previousCache) {
  return {
    atmosphereMode: previousConfirmed?.atmosphereMode || "manual",
    confirmed: previousConfirmed || null,
    cache: previousCache || null,
    switchedToIcao: false,
  };
}
