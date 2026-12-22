'use client';

import { type Label } from '@/db/schema';
import { Tag } from 'lucide-react';

interface LabelFilterProps {
  labels: Label[];
  activeLabelId: string | null;
  onSelectLabel: (labelId: string | null) => void;
  labelCounts?: Record<string, number>;
}

export function LabelFilter({
  labels,
  activeLabelId,
  onSelectLabel,
  labelCounts = {},
}: LabelFilterProps) {
  if (labels.length === 0) return null;

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none no-scrollbar text-xs">
      <div className="flex items-center gap-1 text-slate-400 dark:text-slate-500 font-medium shrink-0 mr-1 text-[11px] uppercase tracking-wider">
        <Tag className="w-3 h-3" />
        <span>Tags:</span>
      </div>

      {labels.map((label) => {
        const isActive = activeLabelId === label.id;
        const count = labelCounts[label.id] || 0;

        return (
          <button
            key={label.id}
            onClick={() => onSelectLabel(isActive ? null : label.id)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium transition-all whitespace-nowrap shrink-0 text-xs border ${
              isActive
                ? 'shadow-xs border-transparent text-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
            style={
              isActive
                ? { backgroundColor: label.color }
                : { borderLeftColor: label.color, borderLeftWidth: '3px' }
            }
          >
            <span>#{label.name}</span>
            {count > 0 && (
              <span
                className={`text-[10px] px-1 py-0.2 rounded-full font-semibold ${
                  isActive
                    ? 'bg-black/20 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                }`}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}

      {activeLabelId && (
        <button
          onClick={() => onSelectLabel(null)}
          className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline shrink-0 ml-1"
        >
          Clear tag filter
        </button>
      )}
    </div>
  );
}

