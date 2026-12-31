const STATIC_CACHE = 'brainbook-static-v2';
const PAGES_CACHE = 'brainbook-pages-v2';
const PRECACHE_URLS = [
  '/manifest.json',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE && k !== PAGES_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function matchStaticAsset(request) {
  const cache = await caches.open(STATIC_CACHE);
  return (
    (await cache.match(request)) ||
    (await cache.match(request, { ignoreSearch: true })) ||
    null
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never intercept non-GET requests (Server Actions, POST /api/*, etc.)
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never cache auth callbacks or API endpoints
  if (url.pathname.startsWith('/auth/') || url.pathname.startsWith('/api/')) {
    return;
  }

  // 1. Next.js static bundles & PWA assets
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.json'
  ) {
    const isLocalHost =
      self.location.hostname === 'localhost' ||
      self.location.hostname === '127.0.0.1';
    const isDevMutableChunk =
      url.pathname.startsWith('/_next/static/') &&
      (isLocalHost ||
        url.pathname.includes('turbopack') ||
        url.pathname.includes('node_modules_') ||
        url.pathname.includes('src_') ||
        url.pathname.includes('[') ||
        url.pathname.includes('%5B') ||
        url.searchParams.has('v'));

    event.respondWith(
      (async () => {
        const offline =
          typeof self.navigator !== 'undefined' && !self.navigator.onLine;

        if (isDevMutableChunk && !offline) {
          try {
            const response = await fetch(request);
            if (response.ok && response.type === 'basic') {
              const copy = response.clone();
              event.waitUntil(
                caches
                  .open(STATIC_CACHE)
                  .then((cache) => cache.put(request, copy))
              );
            }
            return response;
          } catch {
            const fallback = await matchStaticAsset(request);
            if (fallback) return fallback;
            return new Response('', { status: 504 });
          }
        }

        const cached = await matchStaticAsset(request);
        if (cached) return cached;

        try {
          const response = await fetch(request);
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            event.waitUntil(
              caches
                .open(STATIC_CACHE)
                .then((cache) => cache.put(request, copy))
            );
          }
          return response;
        } catch {
          return new Response('', { status: 504 });
        }
      })()
    );
    return;
  }

  // 2. HTML page navigations & warm-up fetches -> Network-First with Cache Fallback
  const isNavigate =
    request.mode === 'navigate' ||
    request.headers.get('x-sw-precache') === '1' ||
    (request.headers.get('accept') || '').includes('text/html');

  if (isNavigate) {
    event.respondWith(
      (async () => {
        if (
          typeof self.navigator !== 'undefined' &&
          !self.navigator.onLine &&
          (url.pathname === '/' || url.pathname === '/archive')
        ) {
          const pagesCache = await caches.open(PAGES_CACHE);
          const cachedOffline =
            (await pagesCache.match(url.pathname)) ||
            (await pagesCache.match('/'));
          if (cachedOffline) return cachedOffline;
        }

        try {
          const response = await fetch(request);
          if (
            response.ok &&
            !response.redirected &&
            response.type === 'basic' &&
            (url.pathname === '/' || url.pathname === '/archive')
          ) {
            const copy = response.clone();
            event.waitUntil(
              caches
                .open(PAGES_CACHE)
                .then((cache) => cache.put(url.pathname, copy))
            );
          }
          return response;
        } catch {
          const pagesCache = await caches.open(PAGES_CACHE);
          const cachedPage =
            (await pagesCache.match(url.pathname)) ||
            (await pagesCache.match('/'));
          if (cachedPage) return cachedPage;
          return new Response(
            '<!doctype html><html><body style="font-family:sans-serif;padding:2rem;text-align:center"><h2>BrainBook Offline</h2><p>Reconnect to load this page for the first time.</p></body></html>',
            {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          );
        }
      })()
    );
    return;
  }

  // 3. RSC / other same-origin GETs -> Network-First with Cache Fallback
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          event.waitUntil(
            caches.open(PAGES_CACHE).then((cache) => cache.put(request, copy))
          );
        }
        return response;
      })
      .catch(async () => {
        const pagesCache = await caches.open(PAGES_CACHE);
        const cached = await pagesCache.match(request);
        if (cached) return cached;
        return new Response('', { status: 504 });
      })
  );
});
