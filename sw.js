/* Legt das Programm auf dem Gerät ab, damit es ohne Internet startet. */
const V = 'zb-1.0-ff6373', FILES = ["./", "LIZENZEN.txt", "app.js", "calc.js", "fonts/barlow-latin-400-normal.woff2", "fonts/barlow-latin-600-normal.woff2", "fonts/barlow-semi-condensed-latin-600-normal.woff2", "icon-180.png", "icon-192.png", "icon-512.png", "manifest.webmanifest", "model.bin", "nummer.bin", "pdf.js", "reader.js", "scan.js", "style.css", "sync.js", "xlsx.js"];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('zb-') && n !== V).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('message', e => { if (e.data === 'neu') skipWaiting() });
addEventListener('fetch', e => { const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(registration.scope)) return;
  e.respondWith(caches.open(V).then(async c => await c.match(e.request.mode === 'navigate' && !/\.\w+$/.test(u.pathname) ? './' : e.request, { ignoreSearch: true }) || fetch(e.request))) });
