'use client';

import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import { Compass, LogOut, User as UserIcon } from 'lucide-react';
import { useState } from 'react';
import { clearOfflineStore } from '@/lib/offline-store';
import { startAppTour } from './AppTour';

interface UserMenuProps {
  userEmail?: string;
  userName?: string;
}

export function UserMenu({ userEmail, userName }: UserMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const router = useRouter();

  const handleSignOut = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOpen(false);
      return;
    }

    const supabase = createClient();
    await supabase.auth.signOut();
    await clearOfflineStore().catch(() => {});
    if (typeof window !== 'undefined' && 'caches' in window) {
      await caches.delete('brainbook-pages-v2').catch(() => {});
    }
    router.push('/login');
    router.refresh();
  };

  const displayName = userName || userEmail?.split('@')[0] || 'User';
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-center w-8 h-8 rounded-full bg-blue-600 text-white font-medium text-xs hover:bg-blue-700 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
        title={displayName}
      >
        {initial || <UserIcon className="w-4 h-4" />}
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute right-0 mt-2 w-56 rounded-xl bg-white dark:bg-slate-900 shadow-xl border border-slate-200 dark:border-slate-800 py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
            <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
                {displayName}
              </p>
              {userEmail && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {userEmail}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                startAppTour();
              }}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Compass className="w-4 h-4 text-blue-500" />
              <span>Take a tour</span>
            </button>
            <button
              onClick={handleSignOut}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

