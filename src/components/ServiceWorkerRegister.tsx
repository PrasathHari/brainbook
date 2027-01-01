'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const STATIC_CACHE = 'brainbook-static-v2';
const PAGES_CACHE = 'brainbook-pages-v2';
const warmedPages = new Set<string>();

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

    const registerWorker = async () => {
      try {
        await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      } catch (err) {
        console.error('Service worker registration failed:', err);
      }
    };

    void registerWorker();

    return () => {
      cancelled = true;
      void cancelled;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    if (pathname !== '/' && pathname !== '/archive') return;
    if (!navigator.onLine || !('caches' in window)) return;
    if (warmedPages.has(pathname)) return;

    let cancelled = false;

    const warmOnce = async () => {
      warmedPages.add(pathname);

      // Warm-cache the page shell once per session so offline reload works,
      // without refetching on every navigation or looping in a PerformanceObserver.
      const res = await fetch(pathname, {
        credentials: 'same-origin',
        headers: { 'x-sw-precache': '1' },
      }).catch(() => null);

      if (cancelled) return;

      const htmlStaticUrls: string[] = [];
      if (res && res.ok && !res.redirected) {
        const pageCache = await caches.open(PAGES_CACHE);
        await pageCache.put(pathname, res.clone());
        const html = await res.text().catch(() => '');
        const matches = html.match(/\/_next\/static\/[^"'\s)\\<>]+/g) || [];
        htmlStaticUrls.push(...matches);
      } else {
        warmedPages.delete(pathname);
      }

      if (cancelled) return;

      const domAssetUrls = Array.from(
        document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
          'script[src*="/_next/static/"], link[href*="/_next/static/"]'
        )
      )
        .map((el) => (el instanceof HTMLScriptElement ? el.src : el.href))
        .filter((url) => url && !isMutableDevStaticUrl(url));

      const perfAssetUrls = performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter(
          (name) => name.includes('/_next/static/') && !isMutableDevStaticUrl(name)
        );

      await cacheStaticAssetUrls([
        ...htmlStaticUrls,
        ...domAssetUrls,
        ...perfAssetUrls,
      ]);
    };

    const timer = window.setTimeout(() => {
      void warmOnce();
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pathname]);

  return null;
}
