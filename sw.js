const CACHE_NAME = 'vic-app-v12-dual-space-r2';
const ASSETS = [
  './',
  './index.html',
  './truck.html',
  './shop133.html',
  './three.min.js',
  './manifest.json',
  './icon-512.svg',
  './vic-v11-bridge.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isHTML =
    event.request.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('/');

  if (isHTML) {
    // Network-first for HTML so updates come through, with exact cached fallback offline
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            if (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
              return caches.match('./index.html');
            }
            return new Response('Offline — open this space once while online to cache it.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain' }
            });
          })
        )
    );
    return;
  }

  // Cache-first for supporting assets (JS, SVG, manifest)
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      });
    })
  );
});
