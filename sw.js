// Lets Day Mark open without internet. The newest files are used whenever there is a connection;
// the saved copies are used when there isn't one, or when it takes longer than 3 seconds.
const CACHE = 'daymark-1';
const FILES = ['./', 'theme.css', 'config.js', 'mock-data.js', 'graphs.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const URLS = FILES.map((file) => new URL(file, self.registration.scope).href);

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(URLS.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((name) => name.startsWith('daymark-') && name !== CACHE).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = request.mode === 'navigate' ? URLS[0] : request.url;
  if (!URLS.includes(url)) return;
  const fresh = fetch(url, { cache: 'no-cache' }).then(async (response) => {
    if (response.ok) { const cache = await caches.open(CACHE); await cache.put(url, response.clone()); }
    return response;
  });
  event.waitUntil(fresh.catch(() => {}));
  event.respondWith((async () => {
    const saved = await caches.match(url);
    if (!saved) return fresh;
    const slow = new Promise((resolve) => setTimeout(resolve, 3000, saved));
    return Promise.race([fresh.then((response) => (response.ok ? response : saved), () => saved), slow]);
  })());
});
