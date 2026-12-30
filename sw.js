// Guarda una copia de la app y de los horarios que se usan, para abrirla sin cobertura.
// Siempre manda la red; la copia solo sale si la red falla o tarda. Los datos en directo no se guardan.
const CACHE = 'metropolista-1';
const WAIT = 3500; // ms que se espera a la red si hay copia
const fromCopy = new Set(); // páginas abiertas con la copia: sus módulos salen de ella, para no mezclar versiones

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('metropolista-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const name = (url) => url.origin + url.pathname.replace(/\/index\.html$/, '/');

async function answer(e) {
  const { request } = e;
  const url = new URL(request.url);
  const cache = await caches.open(CACHE);
  const copy = await cache.match(name(url));
  const page = request.mode === 'navigate';
  const fresh = request.cache === 'reload'; // la app ya sabe que su copia no vale
  const code = ['script', 'style', 'worker'].includes(request.destination);
  if (copy && code && fromCopy.has(e.clientId)) return copy;
  const network = fetch(request).then((r) => {
    if (r.ok) e.waitUntil(cache.put(name(url), r.clone()));
    return r;
  });
  if (!copy) return network;
  const useCopy = () => {
    if (page) fromCopy.add(e.resultingClientId);
    return copy;
  };
  // El código no lleva límite de tiempo: mejor esperar que juntar dos versiones.
  const late = code || fresh ? new Promise(() => {}) : new Promise((ok) => { setTimeout(() => ok(null), WAIT); });
  try { return (await Promise.race([network, late])) ?? useCopy(); } catch { return useCopy(); }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  const reply = answer(e);
  e.waitUntil(reply.catch(() => {}));
  e.respondWith(reply);
});
