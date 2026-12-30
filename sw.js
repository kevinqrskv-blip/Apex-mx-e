/* APEX MX · Motocross — service worker.
   Guarda el juego en caché para abrir la app instalada sin conexión. */
const VERSION = 'apexmx-v33';
const SCOPE = self.registration.scope;
const abs = (p) => new URL(p, SCOPE).href;

const INDEX = abs('./index.html');
const ROOT = abs('./');

// Recursos mínimos para arrancar sin red: páginas, iconos, Three.js y fuentes.
const CORE = [
  './',
  './index.html',
  './apex-mx-local.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './assets/dirt.jpg',
  './assets/grass.jpg',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js',
  'https://unpkg.com/three@0.170.0/build/three.module.js',
  'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700;800;900&family=Barlow:wght@500;600;700&display=swap'
];
const CDN_HOSTS = new Set(['cdn.jsdelivr.net', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com']);

// Una redirección seguida por fetch() no se puede devolver tal cual como respuesta de navegación.
// Se envuelve el cuerpo en una Response nueva (sin marca de redirección) para poder usarla.
function clean(res) {
  if (!res || !res.redirected) return res;
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.allSettled(CORE.map(async (p) => {
      const url = abs(p);
      try {
        const res = await fetch(url, { mode: 'cors', cache: 'reload' });
        if (res && res.ok) await cache.put(url, clean(res));
      } catch (err) {
        // Sin red en este momento: se guardará al usarlo por primera vez.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin && url.pathname.endsWith('/sw.js')) return; // el navegador gestiona el propio SW
  if (!sameOrigin && !CDN_HOSTS.has(url.hostname)) return;

  // Páginas: primero la red (para recibir versiones nuevas); sin red, la copia guardada.
  if (req.mode === 'navigate') {
    const key = url.origin + url.pathname;
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const res = clean(await fetch(req));
        if (res && res.ok) {
          try { await cache.put(key, res.clone()); } catch (e) {}
        }
        return res;
      } catch (err) {
        const cached =
          (await cache.match(key, { ignoreVary: true })) ||
          (await cache.match(ROOT, { ignoreVary: true })) ||
          (await cache.match(INDEX, { ignoreVary: true }));
        return cached ? clean(cached) : Response.error();
      }
    })());
    return;
  }

  // Recursos (propios, Three.js y fuentes): caché primero; si falta, red y se guarda.
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(url.href, { ignoreVary: true });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) {
        try { await cache.put(url.href, res.clone()); } catch (e) {}
      }
      return res;
    } catch (err) {
      return Response.error();
    }
  })());
});
