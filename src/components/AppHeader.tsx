import Link from 'next/link';
import { Archive, ArrowLeft, Brain } from 'lucide-react';
import { ConnectionBadge } from './ConnectionBadge';
import { DarkModeToggle } from './DarkModeToggle';
import { TourTriggerButton } from './TourTriggerButton';
import { UserMenu } from './UserMenu';

interface AppHeaderProps {
  userEmail?: string;
  userName?: string;
  archivedCount?: number;
  currentView?: 'home' | 'archive';
}

export function AppHeader({
  userEmail,
  userName,
  archivedCount = 0,
  currentView = 'home',
}: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 backdrop-blur-md bg-white/80 dark:bg-slate-950/80 border-b border-slate-200/80 dark:border-slate-800/80">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          {currentView === 'archive' ? (
            <Link
              href="/"
              className="flex items-center gap-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors group"
            >
              <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 group-hover:bg-slate-200 dark:group-hover:bg-slate-700 transition-colors">
                <ArrowLeft className="w-4 h-4" />
              </div>
              <div>
                <h1 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white tracking-tight leading-none">
                  Completed &amp; Archived
                </h1>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium mt-0.5">
                  Back to active notes
                </p>
              </div>
            </Link>
          ) : (
            <Link href="/" className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-blue-600 text-white shadow-sm">
                <Brain className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white tracking-tight leading-none">
                  BrainBook
                </h1>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium mt-0.5">
                  Quick Note Capture
                </p>
              </div>
            </Link>
          )}
        </div>

        <div className="flex items-center gap-2">
          <ConnectionBadge />

          {currentView === 'home' && (
            <Link
              href="/archive"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-800 transition-colors"
              title="View completed & archived notes"
            >
              <Archive className="w-3.5 h-3.5 text-indigo-500" />
              <span className="hidden sm:inline">Archive</span>
              {archivedCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                  {archivedCount}
                </span>
              )}
            </Link>
          )}

          {currentView === 'home' && <TourTriggerButton />}
          <DarkModeToggle />
          <UserMenu userEmail={userEmail} userName={userName} />
        </div>
      </div>
    </header>
  );
}
