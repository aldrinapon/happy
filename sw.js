// HAPPY app shell: always fetch the newest page from the network, fall back to the last copy when offline.
// Hub data (Supabase, Claude, weather) is never cached.
const CACHE = 'happy-shell-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './icon-192.png', './icon-512.png']).catch(() => {}))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // never touch hub/API calls
  e.respondWith(fetch(req).then((res) => { if (res.ok && (req.mode === 'navigate' || /\.(png|js|css|html)$/.test(url.pathname))) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
    .catch(() => caches.match(req).then((r) => r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))));
});
