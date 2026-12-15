/* BunnyCraft Together offline shell. A new build changes the cache name. */
const CACHE = "bunnycraft-b3a2aac810f0";
const PRECACHE = ["./assets/index-BTQtyM94.css","./assets/index-Cd7BGy1g.js","./assets/mesher.worker-DPfy14T1.js","./favicon.svg","./icons/icon-192.png","./icons/icon-512.png","./index.html","./manifest.webmanifest","./models/hammer-gold.glb","./models/hammer-iron.glb","./models/hammer-wood.glb","./og.jpg","./studio-badge.svg"];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECACHE);
    const index = await cache.match('./index.html');
    if (index) await cache.put('./', index.clone());
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        const cache = await caches.open(CACHE);
        await cache.put('./index.html', fresh.clone());
        return fresh;
      } catch {
        return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const fresh = await fetch(request);
    if (fresh.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(request, fresh.clone());
    }
    return fresh;
  })());
});
