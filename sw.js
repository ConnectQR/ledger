const CACHE_VERSION = 'little-ledger-app-v5';

const APP_SHELL = [
  './',
  './index.html',
  './css/app.css',
  './css/components.css',
  './css/motion.css',
  './css/navidad.css',
  './css/print.css',
  './css/themes.css',
  './css/tokens.css',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/app.js',
  './js/bank.js',
  './js/decor.js',
  './js/format.js',
  './js/icons.js',
  './js/importer.js',
  './js/nav.js',
  './js/periods.js',
  './js/photos.js',
  './js/plan.js',
  './js/stats.js',
  './js/store.js',
  './js/theme.js',
  './js/ui.js',
  './js/views/ajustes.js',
  './js/views/categoria.js',
  './js/views/categorias.js',
  './js/views/clasificar.js',
  './js/views/cuentas.js',
  './js/views/goal.js',
  './js/views/goals.js',
  './js/views/graficos.js',
  './js/views/habituales.js',
  './js/views/importar.js',
  './js/views/inicio.js',
  './js/views/mas.js',
  './js/views/mov.js',
  './js/views/movimientos.js',
  './js/views/nuevo.js',
  './js/views/plan.js',
  './js/views/recordatorios.js',
  './js/xlsx-write.js',
  './js/xlsx.js',
  './manifest.webmanifest'
];

// Estrategia: RED PRIMERO. Con internet siempre se usa la última versión publicada
// en GitHub (aunque se edite el código directamente allí y no se cambie CACHE_VERSION);
// sin internet, o si la red tarda más de NETWORK_TIMEOUT_MS, se usa la copia guardada.
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      // Uno a uno: si falta algún archivo, el resto se guarda igual.
      .then((cache) => Promise.all(APP_SHELL.map((url) =>
        cache.add(new Request(url, { cache: 'no-cache' })).catch(() => undefined))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names
          .filter((name) => name.startsWith('little-ledger-app-') && name !== CACHE_VERSION)
          .map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_VERSION);
  const network = fetch(request, { cache: 'no-cache' }).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  });
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
  try {
    const fast = await Promise.race([network, timeout]);
    if (fast && fast.ok) return fast;
  } catch { /* sin red */ }
  const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' })
    || (request.mode === 'navigate' ? await cache.match('./index.html') : null);
  if (cached) return cached;
  return network; // ni red rápida ni copia: esperamos a la red
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  event.respondWith(networkFirst(request));
});
