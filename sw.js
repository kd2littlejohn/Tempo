// Tempo service worker: opens offline and loads instantly after the first visit.
// Bump VERSION whenever app files change so phones pick up the update.
const VERSION = 'tempo2-v1';
const SHELL = ['./', 'index.html', 'main.js', 'config.js', 'manifest.webmanifest', 'styles/app.css', 'logo.jpg', 'tempo-logo.jpg',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'core/app.js', 'core/api.js', 'core/auth.js', 'core/calendar.js', 'core/docs.js', 'core/ics.js', 'core/schedule.js', 'core/state.js', 'core/store.js', 'core/util.js',
  'modules/today.js', 'modules/day.js', 'modules/checkin.js', 'modules/plan.js', 'modules/more.js', 'modules/profile.js', 'modules/dialogs.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    // App files: answer from the cache at once, refresh it in the background.
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(r, { ignoreSearch: r.mode === 'navigate' });
      const net = fetch(r).then(res => { if (res.ok) c.put(r.mode === 'navigate' ? 'index.html' : r, res.clone()); return res; }).catch(() => null);
      return hit || (await net) || (r.mode === 'navigate' ? c.match('index.html') : Response.error());
    }));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(caches.open(VERSION).then(async c => (await c.match(r)) || fetch(r).then(res => { c.put(r, res.clone()); return res; })));
  }
  // Everything else (Google sign-in, Apps Script) always goes to the network.
});
