const CACHE_NAME = "aura-music-shell-v20";
const SHELL_ASSETS = [
  "/",
  "/manifest.json",
  "/icons/aura-icon.svg",
  "/css/styles.css",
  "/js/app.js",
  "/js/audio-fx.js",
  "/js/auth-history-utils.js",
  "/js/beat-engine.js",
  "/js/scene3d.js",
  "/js/snow.js",
  "/js/lyrics.js",
  "/js/lyrics-fx.js",
  "/js/transliterate.js",
  "/js/lrc-utils.js",
  "/js/premium-utils.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }

  // Network-first for shell assets so updates apply immediately, falling back to cache offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
