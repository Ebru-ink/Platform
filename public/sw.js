/*
 * ebru's service worker. The board opens instantly on a second visit and its shell works offline:
 *   - built assets (/assets/*) have hashed names, so a file never changes: served from the cache, fetched once;
 *   - the page itself is always the newest when online (network first), the last one seen when offline;
 *   - images, sounds and fonts are served from the cache and refreshed in the background.
 * Nothing else is touched: Appwrite (api.<domain>), Google and every other origin go straight to the network, and so do
 * all requests that are not GET. A project's data is never cached here; Realtime keeps it live.
 */
const SHELL = 'ebru-shell-v1';
const ASSETS = 'ebru-assets-v1';
const MEDIA = 'ebru-media-v1';
const KEEP = new Set([SHELL, ASSETS, MEDIA]);
const MOST_ASSETS = 150;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (!KEEP.has(name)) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

async function trim(cache, most) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - most; i++) await cache.delete(keys[i]);
}

async function hashed(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    void trim(cache, MOST_ASSETS);
  }
  return response;
}

async function page(request) {
  const cache = await caches.open(SHELL);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put('/', response.clone());
    return response;
  } catch (error) {
    const last = await cache.match('/');
    if (last) return last;
    throw error;
  }
}

async function media(request, event) {
  const cache = await caches.open(MEDIA);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then((response) => {
      if (response.ok) void cache.put(request, response.clone());
      return response;
    })
    .catch(() => hit);
  if (hit) {
    event.waitUntil(fresh);
    return hit;
  }
  return fresh;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (url.pathname.startsWith('/assets/')) event.respondWith(hashed(request));
  else if (/\.(webp|png|jpe?g|svg|avif|mp3|ogg|wav|woff2?)$/.test(url.pathname)) event.respondWith(media(request, event));
});
