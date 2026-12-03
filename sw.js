const CACHE = "dead-zero-v11";
const ASSETS = [
  "./",
  "./index.html",
  "./game.js",
  "./manifest.webmanifest",
  "./assets/street.jpg",
  "./assets/street-rain.jpg",
  "./assets/street-dawn.jpg",
  "./assets/street-fire.jpg",
  "./assets/street-ash.jpg",
  "./assets/shambler-walk.png",
  "./assets/runner-walk.png",
  "./assets/brute-walk.png",
  "./assets/shambler-zones.png",
  "./assets/runner-zones.png",
  "./assets/brute-zones.png",
  "./assets/blood.png",
  "./assets/crate.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetched = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || fetched;
    }),
  );
});
