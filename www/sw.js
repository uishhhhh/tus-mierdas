// Copia local para que la app abra sin internet. Con red, siempre pide la version nueva.
const CACHE = 'tm-v11-terminal-sync';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const res = await Promise.race([
        fetch(r, { cache: 'no-cache' }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('lento')), 4000))
      ]);
      if (res && res.ok) c.put(r, res.clone());
      return res;
    } catch (err) {
      const hit = await c.match(r);
      if (hit) return hit;
      if (r.mode === 'navigate') {
        const idx = (await c.match('index.html')) || (await c.match('./'));
        if (idx) return idx;
      }
      return Response.error();
    }
  })());
});
