export const CACHE_VERSION = "ballistics-static-v2.0.32";

export const PRECACHE_URLS = [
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

export function shouldRegisterServiceWorker(nav = globalThis.navigator, loc = globalThis.location) {
  if (!nav || !("serviceWorker" in nav)) return false;
  if (!loc) return false;
  return loc.protocol === "http:" || loc.protocol === "https:";
}

export function registerServiceWorker(nav = globalThis.navigator, loc = globalThis.location) {
  if (!shouldRegisterServiceWorker(nav, loc)) {
    return Promise.resolve({ ok: false, reason: "unsupported" });
  }
  return nav.serviceWorker.register("./sw.js").then(
    (registration) => ({ ok: true, registration }),
    (error) => ({ ok: false, reason: "register-failed", error }),
  );
}
