// Always the newest copy when online, the last one when not.
const FILES = ['./', 'app.js', 'engine.js', 'mediabunny.js', 'icon.png', 'manifest.webmanifest'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open('cutter').then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range')) return;
  const own = u.pathname.match(/\/save\/(out-\d+\.mp4)\/([^/]+)$/); if (own) { e.respondWith(mine(own[1], own[2])); return; }
  const key = u.origin + u.pathname;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => { if (r.status === 200) { const copy = r.clone(); e.waitUntil(caches.open('cutter').then(c => c.put(key, copy))); } return r; }).catch(() => caches.match(key)));
});
// save/<file>/<name>.mp4: the exported video from this phone, handed over as an ordinary download. It never leaves the phone.
async function mine(id, name) { try { const f = await (await (await navigator.storage.getDirectory()).getFileHandle(id)).getFile(); return new Response(f, { headers: { 'Content-Type': 'video/mp4', 'Content-Length': f.size, 'Content-Disposition': `attachment; filename*=UTF-8''${name}` } }); } catch { return Response.redirect(self.registration.scope); } }
