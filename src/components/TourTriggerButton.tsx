'use client';

import { HelpCircle } from 'lucide-react';
import { startAppTour } from './AppTour';

export function TourTriggerButton() {
  return (
    <button
      type="button"
      onClick={startAppTour}
      data-testid="start-tour-btn"
      aria-label="Start app tour"
      title="Take a quick tour"
      className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
    >
      <HelpCircle className="w-4 h-4" />
    </button>
  );
}
