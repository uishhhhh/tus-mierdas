// Índigo. Actualizar solo la copia de esta app, sin tocar los datos tm_ del móvil.
const CACHE = 'tm-v14-calendario';
const ASSETS = [
  './', 'index.html', 'css/app.css?v=14', 'js/app.js?v=14', 'js/indigo.js?v=14',
  'fonts/inter-es.woff2', 'js/ical.min.js', 'js/sheets-sync.js', 'js/sync-merge.js'
];
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(ASSETS.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key !== CACHE && /^tm-v\d+(?:-|$)/.test(key)) await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const r = event.request;
  if (r.method !== 'GET' || !r.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    let timer;
    try {
      const res = await Promise.race([
        fetch(r, { cache: 'no-cache' }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('lento')), 4000); })
      ]);
      if (res.ok) {
        try { await cache.put(r, res.clone()); } catch { /* La respuesta de red sigue siendo válida. */ }
        return res;
      }
      return (await cache.match(r)) || res;
    } catch {
      const hit = await cache.match(r);
      if (hit) return hit;
      if (r.mode === 'navigate') {
        const index = (await cache.match('./')) || (await cache.match('index.html'));
        if (index) return index;
      }
      return Response.error();
    } finally { clearTimeout(timer); }
  })());
});
