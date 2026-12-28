// Keeps the app itself on the phone so it opens quickly. Photos are cached by the app, not here.
const BASE = '/Worn/test/';
const PREFIX = `worn-shell:${BASE}:`;
const CACHE = `${PREFIX}b05e496f7eb2`;
const FILES = ["/Worn/test/","/Worn/test/icon.png","/Worn/test/manifest.webmanifest","/Worn/test/assets/index-Bvjq9AlZ.css","/Worn/test/assets/index-Cjt4Fowp.js"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
  if (e.request.mode === 'navigate') {
    // GitHub lets phones reuse a page for 10 minutes. Always ask for the current one.
    e.respondWith(fetch(url.href, { cache: 'no-cache' }).catch(async () => (await caches.match(BASE)) ?? Response.error()));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request)));
  }
});
