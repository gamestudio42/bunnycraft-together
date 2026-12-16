/* BunnyCraft Together offline shell. A new build changes the cache name. */
const CACHE = "bunnycraft-2e4cf236959a";
const PRECACHE = ["./assets/index-Bi4-Mwxz.js","./assets/index-C5RZ_KRH.css","./assets/mesher.worker-DPfy14T1.js","./favicon.svg","./gs42/vinhetas.css","./gs42/vinhetas.js","./icons/icon-192.png","./icons/icon-512.png","./index.html","./manifest.webmanifest","./midia/gamestudio42-logo.svg","./midia/gamestudio42-logo.webp","./midia/gamestudio42.mp4","./models/hammer-gold.glb","./models/hammer-iron.glb","./models/hammer-wood.glb","./og.jpg","./studio-badge.svg"];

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
