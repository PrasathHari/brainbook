'use client';

import { useEffect, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';

export function ConnectionBadge() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const sync = () => {
      setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    };
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  return (
    <span
      data-testid="connection-status"
      role="status"
      aria-live="polite"
      title={
        isOnline
          ? 'Online — changes sync directly to cloud'
          : 'Offline — changes save locally and sync when reconnected'
      }
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
        isOnline
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
          : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700/80'
      }`}
    >
      {isOnline ? (
        <>
          <Wifi className="w-3 h-3 text-emerald-500" />
          <span className="hidden sm:inline">Online</span>
        </>
      ) : (
        <>
          <WifiOff className="w-3 h-3 text-amber-500" />
          <span>Offline</span>
        </>
      )}
    </span>
  );
}
