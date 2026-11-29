/* WORKFORCE service worker
 * Saugumo taisyklės:
 *  - Talpinami TIK šio domeno statiniai failai (JS, CSS, ikonos, šriftai, manifestas).
 *  - Supabase / API / dokumentai / bet kokie kitų domenų užklausos NIEKADA netalpinami.
 *  - Ne-GET užklausos (pvz. lankomumo registracija) niekada neperimamos ir neeilinamos —
 *    be interneto registracija neįmanoma.
 */
const VERSION = '__BUILD_VERSION__';
const PRECACHE = __PRECACHE_LIST__;
const CACHE = `wf-static-${VERSION}`;
const SHELL = '/index.html';
const STATIC_EXT = /\.(?:js|css|png|svg|ico|woff2?|webmanifest)$/i;
const NEVER = [/^\/api\//, /^\/sw\.js$/];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('wf-') && k !== CACHE).map((k) => caches.delete(k)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase ir kiti domenai — tiesiai į tinklą
  if (NEVER.some((re) => re.test(url.pathname))) return;

  // Navigacija: app shell (jame nėra asmeninių duomenų). Tinklas pirmiausia, kad būtų nauja versija.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const preload = await event.preloadResponse;
        if (preload) return preload;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3500);
        const res = await fetch(req, { signal: ctrl.signal });
        clearTimeout(timer);
        return res;
      } catch {
        const cached = await caches.match(SHELL, { cacheName: CACHE });
        return cached || new Response('<h1>Nėra ryšio</h1>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  if (!STATIC_EXT.test(url.pathname)) return;

  // Statiniai failai: talpykla pirmiausia (versijuojama per CACHE pavadinimą)
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic' && !res.headers.get('Cache-Control')?.includes('no-store')) {
      cache.put(req, res.clone());
    }
    return res;
  })());
});

// ---------- Push pranešimai ----------
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'WORKFORCE';
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';
  event.waitUntil((async () => {
    await self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: data.tag || data.kind || undefined,
      lang: 'lt',
      data: { url },
    });
    if (typeof data.unread === 'number' && self.navigator.setAppBadge) {
      try { await self.navigator.setAppBadge(data.unread); } catch { /* nepalaikoma */ }
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus();
        c.postMessage({ type: 'NAVIGATE', url: new URL(target).pathname + new URL(target).search });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});

self.addEventListener('pushsubscriptionchange', (event) => {
  // Naršyklė pakeitė prenumeratą — programėlė ją atnaujins kitą kartą atidarius.
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => cs.forEach((c) => c.postMessage({ type: 'PUSH_RESUBSCRIBE' }))));
});
