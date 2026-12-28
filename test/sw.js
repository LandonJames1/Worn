// Keeps the app itself on the phone so it opens quickly. Photos are cached by the app, not here.
const BASE = '/Worn/test/';
const PREFIX = `worn-shell:${BASE}:`;
const CACHE = `${PREFIX}4276ac521cca`;
const FILES = ["/Worn/test/","/Worn/test/icon.png","/Worn/test/manifest.webmanifest","/Worn/test/assets/index-B_Yauvrs.js","/Worn/test/assets/index-DihUoaHH.css"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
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
    e.respondWith(fetch(e.request).catch(async () => (await caches.match(BASE)) ?? Response.error()));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request)));
  }
});
