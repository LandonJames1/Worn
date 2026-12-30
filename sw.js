// Keeps the app itself on the phone so it opens quickly. Photos are cached by the app, not here.
const BASE = '/Worn/';
const PREFIX = `worn-shell:${BASE}:`;
const CACHE = `${PREFIX}c584ffad619f`;
const FILES = ["/Worn/","/Worn/icon.png","/Worn/manifest.webmanifest","/Worn/assets/index-BR9yLhEa.js","/Worn/assets/index-BpsBIOpU.css"];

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
