const CACHE_VERSION = "ballistics-static-v2.0.32";
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./css/app.css",
  "./js/app.js",
  "./js/chart.js",
  "./js/target-impact.js",
  "./js/target-card.js",
  "./js/escape.js",
  "./js/export.js",
  "./js/form-units.js",
  "./js/format.js",
  "./js/presets.js",
  "./js/profiles.js",
  "./js/pwa.js",
  "./js/help-view.js",
  "./js/table-scroll.js",
  "./js/storage.js",
  "./js/truing-note.js",
  "./js/validate.js",
  "./js/weather.js",
  "./js/compare.js",
  "./js/pocket.js",
  "./js/form-apply.js",
  "./js/session-file.js",
  "./engine/index.js",
  "./engine/calculate.js",
  "./engine/atmosphere.js",
  "./engine/constants.js",
  "./engine/drag-tables.js",
  "./engine/trajectory.js",
  "./engine/units.js",
  "./engine/elr.js",
  "./engine/truing.js",
  "./manifest.webmanifest",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)),
    )).then(() => self.clients.claim()),
  );
});

function isWeatherRequest(url) {
  return url.hostname === "api.open-meteo.com" || url.hostname === "geocoding-api.open-meteo.com";
}

const PRECACHE_PATHS = new Set(PRECACHE_URLS.map((entry) => {
  if (entry === "./") return "/";
  return `/${entry.replace(/^\.\//, "")}`;
}));

function isPrecacheRequest(url) {
  if (url.pathname === "/" || url.pathname === "/index.html") return true;
  return PRECACHE_PATHS.has(url.pathname);
}

async function isAppShellResponse(response) {
  if (!response || !response.ok) return false;
  const type = String(response.headers.get("content-type") || "");
  if (!type.includes("text/html")) return false;
  const html = await response.clone().text();
  return html.includes('id="inputs-panel"') && html.includes("Trajectory calculator");
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (isWeatherRequest(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(async (response) => {
        try {
          if (await isAppShellResponse(response)) {
            const copy = response.clone();
            const cache = await caches.open(CACHE_VERSION);
            await cache.put("./index.html", copy);
          }
        } catch {
          // Keep serving the navigation response even if the shell cache update fails.
        }
        return response;
      }).catch(() => caches.match("./index.html")),
    );
    return;
  }

  event.respondWith(
    fetch(request).then((response) => {
      if (response && response.ok && url.origin === self.location.origin && isPrecacheRequest(url)) {
        const copy = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request)),
  );
});
