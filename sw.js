const CACHE = 'corrida-dos-v1';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon.png'];
const CDN = ['https://v8.js-dos.com/latest/js-dos.js', 'https://v8.js-dos.com/latest/js-dos.css'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(async c => {
  await c.addAll(SHELL);
  await Promise.allSettled(CDN.map(async u => c.put(u, await fetch(u, { mode: 'no-cors' }))));
  await self.skipWaiting();
})));

self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Primeiro o cache; o que vier da rede (inclusive o emulador) é guardado
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    if (res.ok || res.type === 'opaque') {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
    }
    return res;
  })));
});
