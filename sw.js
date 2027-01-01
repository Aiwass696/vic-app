const CACHE_NAME = 'vic-app-v13-pro-cloud-r32';
const CORE_ASSETS = [
  './',
  './index.html',
  './truck.html',
  './shop133.html',
  './three.min.js',
  './manifest.json',
  './icon-512.svg',
  './vic-v11-bridge.js',
  './vic-cloud.js',
  './vic-importer.js',
  './vic-live-qty.js',
  './vic-space-bridge.js',
  './vic-3d-pro.js',
  './vic-field-pro.js',
  './vendor/qrcode.min.js',
  './vendor/GLTFLoader.js',
  './vendor/zxing.min.js',
  './vendor/pdf-lib.min.js',
  './vendor/tailwindcss.js',
  './vendor/supabase.min.js',
  './vendor/xlsx.full.min.js',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
  './assets/catalog-index.json',
  './assets/dec19-accurate-counts.json',
  './assets/textures/rug.jpg',
  './assets/textures/frame-red.webp',
  './assets/textures/frame-blue.webp',
  './assets/textures/form-yellow-tag.png',
  './assets/textures/form-grok11.png',
  './assets/textures/form-camera.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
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

  // Never intercept Supabase API / Storage calls so auth & realtime sync stay live
  if (url.hostname.endsWith('.supabase.co')) return;
  if (url.origin !== self.location.origin) return;

  const isHTML =
    event.request.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('/');

  if (isHTML) {
    // Network-first for HTML so updates propagate immediately, with exact offline fallback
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

  // Photos & static assets: Cache-first + background populate for instant offline gallery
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
