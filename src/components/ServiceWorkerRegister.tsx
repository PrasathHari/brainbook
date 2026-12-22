'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const STATIC_CACHE = 'brainbook-static-v2';
const PAGES_CACHE = 'brainbook-pages-v2';

function isMutableDevStaticUrl(url: string): boolean {
  return (
    url.includes('turbopack') ||
    url.includes('node_modules_') ||
    url.includes('src_') ||
    url.includes('[') ||
    url.includes('%5B') ||
    url.includes('?v=')
  );
}

async function cacheStaticAssetUrls(urls: string[]): Promise<void> {
  if (urls.length === 0 || !('caches' in window) || !navigator.onLine) return;
  const staticCache = await caches.open(STATIC_CACHE);
  const unique = Array.from(new Set(urls));

  await Promise.all(
    unique.map(async (rawUrl) => {
      try {
        const absolute = new URL(
          rawUrl.replace(/&amp;/g, '&'),
          window.location.origin
        ).href;
        if (!absolute.startsWith(window.location.origin)) return;

        if (!isMutableDevStaticUrl(absolute)) {
          const existing = await staticCache.match(absolute);
          if (existing) return;
        }
        await staticCache.add(absolute);
      } catch {
        // Ignore transient asset fetch errors
      }
    })
  );
}

export function ServiceWorkerRegister() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    let cancelled = false;
    let observer: PerformanceObserver | null = null;

    const registerAndWarmCache = async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        void reg.update().catch(() => {});
        await navigator.serviceWorker.ready;
        if (cancelled) return;

        // Wait briefly for clients.claim() so subsequent fetches are controlled by the SW
        if (!navigator.serviceWorker.controller) {
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 2000);
            navigator.serviceWorker.addEventListener(
              'controllerchange',
              () => {
                window.clearTimeout(timer);
                resolve();
              },
              { once: true }
            );
          });
        }
        if (cancelled) return;

        // Always refresh the authenticated page shell and its static assets when online
        if (
          (pathname === '/' || pathname === '/archive') &&
          navigator.onLine &&
          'caches' in window
        ) {
          const htmlStaticUrls: string[] = [];
          const res = await fetch(pathname, {
            credentials: 'same-origin',
            headers: { 'x-sw-precache': '1' },
          }).catch(() => null);

          if (res && res.ok && !res.redirected) {
            const pageCache = await caches.open(PAGES_CACHE);
            await pageCache.put(pathname, res.clone());
            const html = await res.text().catch(() => '');
            const matches = html.match(/\/_next\/static\/[^"'\s)\\<>]+/g) || [];
            htmlStaticUrls.push(...matches);
          }

          const domAssetUrls = Array.from(
            document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
              'script[src*="/_next/static/"], link[href*="/_next/static/"]'
            )
          )
            .map((el) => (el instanceof HTMLScriptElement ? el.src : el.href))
            .filter(Boolean);

          const perfAssetUrls = performance
            .getEntriesByType('resource')
            .map((entry) => entry.name)
            .filter((name) => name.includes('/_next/static/'));

          await cacheStaticAssetUrls([
            ...htmlStaticUrls,
            ...domAssetUrls,
            ...perfAssetUrls,
          ]);

          if (typeof PerformanceObserver !== 'undefined') {
            observer = new PerformanceObserver((list) => {
              const lazyUrls = list
                .getEntries()
                .map((entry) => entry.name)
                .filter((name) => name.includes('/_next/static/'));
              if (lazyUrls.length > 0) {
                void cacheStaticAssetUrls(lazyUrls);
              }
            });
            try {
              observer.observe({ entryTypes: ['resource'] });
            } catch {
              // Ignore unsupported observer options
            }
          }
        }
      } catch (err) {
        console.error('Service worker registration failed:', err);
      }
    };

    void registerAndWarmCache();

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [pathname]);

  return null;
}
