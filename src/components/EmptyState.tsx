import { Brain, Sparkles } from 'lucide-react';

interface EmptyStateProps {
  filtered?: boolean;
}

export function EmptyState({ filtered }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-slate-900/40">
      <div className="p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 mb-3">
        {filtered ? <Brain className="w-8 h-8" /> : <Sparkles className="w-8 h-8" />}
      </div>
      <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">
        {filtered ? 'No notes in this category' : 'No notes captured yet'}
      </h3>
      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm mt-1">
        {filtered
          ? 'Try switching to another category or capture something new above.'
          : 'Dump your thoughts above! AI will automatically categorize them into wishlist, music, places, todos, and more.'}
      </p>
    </div>
  );
}

