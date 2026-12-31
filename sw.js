// Keeps the app pages on the phone so it opens without internet. Change VERSION with every update.
const VERSION = 'v3';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'items.js', 'scan.js', 'zxing_reader.js', 'zxing_reader.wasm', 'web.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'].concat(['arabic', 'latin'].flatMap((s) => [400, 600, 700].map((w) => `ibm-plex-sans-arabic-${s}-${w}-normal.woff2`)));
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== VERSION).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
