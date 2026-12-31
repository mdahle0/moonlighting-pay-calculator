// Bump CACHE_NAME on every release. It also acts as the release stamp: the page
// notices sw.js changed (see main.js) and reloads itself when the app is
// reopened, so nobody has to clear their cache to get an update.
const CACHE_NAME = 'moonlighting-v96';
const NETWORK_TIMEOUT_MS = 4000;
const PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/supabase-config.js',
  './js/storage.js',
  './js/auth.js',
  './js/calendar.js',
  './js/dashboard.js',
  './js/paychecks.js',
  './js/stats.js',
  './js/ask.js',
  './js/celebrate.js',
  './js/whats-new.js',
  './js/manual-entry.js',
  './js/local-parser.js',
  './js/chat.js',
  './js/settings.js',
  './js/study-tracker.js',
  './js/main.js',
  './icon.svg',
  './favicon-16.png',
  './favicon-32.png',
  './apple-touch-icon.png',
  './icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.url.includes('.supabase.co')) return;

  const sameOrigin = new URL(req.url).origin === self.location.origin;
  event.respondWith(sameOrigin ? networkFirst(req) : cacheFirst(req));
});

// The app's own files: always ask the network first (bypassing the browser's
// HTTP cache, which GitHub Pages sets to 10 minutes) so a new release shows up
// on the very next open. The cache is only a fallback for being offline or on
// a very slow connection, and is refreshed every time the network answers.
async function networkFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  const network = fetch(req, { cache: 'no-cache' }).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  if (!cached) return network;
  const slow = new Promise((resolve) => setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS));
  return Promise.race([network.catch(() => cached), slow]);
}

// Third-party files (the Supabase library from a CDN): rarely change, so serve
// the cached copy and refresh it in the background.
async function cacheFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  const network = fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => cached);
  return cached || network;
}
