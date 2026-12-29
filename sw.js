// Guarda o app no aparelho para abrir sem internet. Aqui entra só o código; os dados ficam no navegador do aparelho.
const V = 'painel-fiscal-c35c95fd', ARQ = ["./", "index.html", "style.css", "sinc.js", "celular.js", "app.js", "lib/chart.umd.js", "icone-180.png", "icone-192.png"];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(ARQ.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('painel-fiscal-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(V).then(async c => (await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
