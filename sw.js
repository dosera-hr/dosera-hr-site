/* DOSERA HR app-shell service worker.
   Caches the shell only. Never caches API/Supabase responses.
   Also receives Web Push notifications for new tasks. */
const CACHE = 'dosera-shell-v5';
const SHELL = ['./', './index.html', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-512-maskable.png', './icons/apple-touch-icon.png',
  './icons/icon-180.png', './logo-horizontal.png', './logo-full.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  /* anything not on this origin (Supabase REST/auth, fonts, etc.) goes straight to the network */
  if (url.origin !== self.location.origin) return;

  /* navigations: network first so a new deploy shows up immediately, cache as offline fallback */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  /* same-origin static assets: cache first, then network */
  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }))
  );
});

/* ---------- Web Push ---------- */

function readPush(e) {
  if (!e.data) return {};
  try { return e.data.json() || {}; } catch (_) {
    try { return { body: e.data.text() }; } catch (__) { return {}; }
  }
}

self.addEventListener('push', e => {
  const d = readPush(e);
  const title = d.title || 'عندك مهمة جديدة';
  const options = {
    body: d.body || 'افتح البوابة عشان تشوف التفاصيل.',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    /* one notification per task: a repeat replaces itself instead of stacking */
    tag: d.tag || 'dosera-task',
    renotify: true,
    data: { url: d.url || './#mine' }
  };
  e.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || './#mine', self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url && c.url.indexOf(self.registration.scope) === 0) {
        try { await c.focus(); } catch (_) {}
        if ('navigate' in c) { try { await c.navigate(target); } catch (_) {} }
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
