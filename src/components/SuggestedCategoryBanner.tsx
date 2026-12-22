'use client';

import { Sparkles, Check, X } from 'lucide-react';
import { type NoteWithCategory } from '@/actions/notes';
import { stripHtml } from '@/lib/rich-text';

interface SuggestedCategoryBannerProps {
  notesWithSuggestions: NoteWithCategory[];
  onAccept: (noteId: string) => Promise<void>;
  onDismiss: (noteId: string) => Promise<void>;
}

export function SuggestedCategoryBanner({
  notesWithSuggestions,
  onAccept,
  onDismiss,
}: SuggestedCategoryBannerProps) {
  if (notesWithSuggestions.length === 0) return null;

  return (
    <div className="space-y-2">
      {notesWithSuggestions.map((note) => (
        <div
          key={note.id}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 sm:p-4 rounded-xl bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/20 border border-amber-200 dark:border-amber-800/60 shadow-sm"
        >
          <div className="flex items-start sm:items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-amber-500 text-white shrink-0 mt-0.5 sm:mt-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                New Category Suggested
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300 line-clamp-1">
                AI recommends{' '}
                <span className="font-semibold underline decoration-amber-400">
                  {note.suggestedCategory}
                </span>{' '}
                for: &ldquo;{stripHtml(note.content)}&rdquo;
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <button
              onClick={() => onAccept(note.id)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 shadow-sm transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              Accept
            </button>
            <button
              onClick={() => onDismiss(note.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Dismiss
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

