/**
 * GENE_OS offline cache.
 *
 * Vite gives every built asset a content hash in its name, so a cached asset can never be stale: a new
 * build asks for a new name. Those are served cache-first. The page itself has a stable name, so it is
 * served network-first and falls back to the cache when there is no connection. Activating a new worker
 * drops the previous cache.
 *
 * Every built asset is cached at install, not only the ones the user happened to open: example records,
 * workers and views load on demand, and one never opened online must still open offline. The build writes
 * the asset list into BUILD below (see `offlinePrecache` in vite.config.ts), which also makes this file
 * change with every release, so browsers install the new worker.
 *
 * Paths are resolved against the worker's own scope, because the app is also served under a project path
 * such as /gene-os/.
 */
const BUILD = { version: 'dev', assets: [] };
const CACHE = `gene-os-${BUILD.version}`;
const SCOPE = new URL(self.registration.scope);
const PRECACHE = [
  '',
  'index.html',
  'manifest.webmanifest',
  'favicon.svg',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'file-icon-256.png',
  'file-icon-128.png',
  'file-icon-64.png',
  'file-icon-48.png',
  'file-icon-32.png',
  'file-icon-16.png',
  ...BUILD.assets,
].map(
  (path) => new URL(path, SCOPE).href,
);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // One by one, so a single failed download does not leave the whole cache empty.
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => undefined))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

/** True for a build output whose file name already identifies its content. */
function isHashedAsset(url) {
  return url.pathname.startsWith(`${SCOPE.pathname}assets/`);
}

// Vary is ignored: the precached copy was fetched without the Origin header a module script sends, and a server
// that answers `Vary: Origin` would otherwise make it miss. Same-origin, same URL is the same file here.
const MATCH = { ignoreVary: true };

async function cacheFirst(request) {
  const cached = await caches.match(request, MATCH);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await caches.match(request, MATCH);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const page = await caches.match(new URL('index.html', SCOPE).href, MATCH);
      if (page) return page;
    }
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Database lookups must never be served from a stale cache, and they are the only cross-origin traffic.
  if (url.origin !== SCOPE.origin) return;
  event.respondWith(isHashedAsset(url) ? cacheFirst(request) : networkFirst(request));
});
