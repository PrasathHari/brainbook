'use client';

import { type Category } from '@/db/schema';

interface CategoryFilterProps {
  categories: Category[];
  activeCategory: string | null; // null means 'All'
  onSelectCategory: (categoryId: string | null) => void;
  categoryCounts?: Record<string, number>;
}

export function CategoryFilter({
  categories,
  activeCategory,
  onSelectCategory,
  categoryCounts = {},
}: CategoryFilterProps) {
  const totalNotes = Object.values(categoryCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none no-scrollbar py-1">
      <button
        onClick={() => onSelectCategory(null)}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
          activeCategory === null
            ? 'bg-blue-600 text-white shadow-sm'
            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
        }`}
      >
        <span>All</span>
        {totalNotes > 0 && (
          <span
            className={`text-[10px] px-1.5 py-0.2 rounded-full ${
              activeCategory === null
                ? 'bg-blue-700 text-blue-100'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
            }`}
          >
            {totalNotes}
          </span>
        )}
      </button>

      {categories.map((cat) => {
        const isActive = activeCategory === cat.id;
        const count = categoryCounts[cat.id] || 0;

        return (
          <button
            key={cat.id}
            onClick={() => onSelectCategory(isActive ? null : cat.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
              isActive
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <span>{cat.emoji}</span>
            <span className="capitalize">{cat.name}</span>
            {count > 0 && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  isActive
                    ? 'bg-blue-700 text-blue-100'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                }`}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

