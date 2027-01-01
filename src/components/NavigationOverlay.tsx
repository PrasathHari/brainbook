'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Loader2 } from 'lucide-react';

const MAX_NAV_OVERLAY_MS = 10000;

export function NavigationOverlay() {
  const pathname = usePathname();
  const [navigatingFrom, setNavigatingFrom] = useState<string | null>(null);

  const isNavigating = navigatingFrom !== null && navigatingFrom === pathname;

  // Safety timeout so the overlay can never get stuck on aborted/failed navigations
  useEffect(() => {
    if (!isNavigating) return;
    const timer = window.setTimeout(() => {
      setNavigatingFrom(null);
    }, MAX_NAV_OVERLAY_MS);
    return () => window.clearTimeout(timer);
  }, [isNavigating]);

  // Detect internal link clicks in the capture phase so the overlay appears immediately
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;

      if (anchor.hasAttribute('download') || anchor.target === '_blank') {
        return;
      }

      const rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.startsWith('#')) {
        return;
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (nextUrl.origin !== window.location.origin) {
        return;
      }

      // Skip links that point to the current page/query
      if (
        nextUrl.pathname === window.location.pathname &&
        nextUrl.search === window.location.search
      ) {
        return;
      }

      setNavigatingFrom(window.location.pathname);
    };

    const handlePageHide = () => {
      setNavigatingFrom(null);
    };

    document.addEventListener('click', handleClick, true);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('click', handleClick, true);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  if (!isNavigating) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading page"
      className="fixed inset-0 z-50 flex items-center justify-center bg-white/60 dark:bg-slate-950/60 backdrop-blur-[2px] transition-opacity"
    >
      <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-lg">
        <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
        <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
          Loading...
        </span>
      </div>
    </div>
  );
}
