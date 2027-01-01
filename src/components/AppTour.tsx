'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Pilcrow,
  Calendar,
  Tag,
  Hash,
  Share2,
} from 'lucide-react';

export const TOUR_EVENT_NAME = 'brainbook:start-tour';
const TOUR_STORAGE_KEY = 'brainbook_tour_completed';

interface TourStep {
  id: string;
  title: string;
  description: string;
  tip: string;
  selector: string;
  icon: React.ComponentType<{ className?: string }>;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'capture',
    title: 'Quick Capture',
    description:
      'Type any thought, task, or link and press Enter to save it right away. Everything works offline too and syncs when you reconnect.',
    tip: 'You can keep up to 50 active items and 50 archived items.',
    selector: '[data-tour="capture-input"]',
    icon: Sparkles,
  },
  {
    id: 'wysiwyg',
    title: 'WYSIWYG Rich Editor',
    description:
      'Click Format while creating a new item (or click any existing note) to open the rich text editor with bold, italic, headings, lists, checklists, and links.',
    tip: 'Any draft text you typed carries right into the editor. Press Cmd+Enter to save.',
    selector: '[data-tour="rich-capture"]',
    icon: Pilcrow,
  },
  {
    id: 'category',
    title: 'Category Tagging',
    description:
      'Click the category chip on a card to organize items into categories like todo, wishlist, idea, or music, and filter your feed from the bar above.',
    tip: 'Categories keep your main feed easy to scan.',
    selector: '[data-tour="note-category"]',
    icon: Tag,
  },
  {
    id: 'due-date',
    title: 'Due Dates & Overdue Banner',
    description:
      'For todo items, click Add due date to pick Today, Tomorrow, Next Week, or a custom date. Items due today or overdue automatically collect in a collapsed banner at the top of your feed.',
    tip: 'Shared collaborators also see due and overdue items in their top banner.',
    selector: '[data-tour="note-due-date"]',
    icon: Calendar,
  },
  {
    id: 'tags',
    title: 'Custom Tags (#labels)',
    description:
      'Click + Tag on a note to create colored custom labels like #weekly-shop or #trip. Group related notes across different categories and filter or search by #tag.',
    tip: 'Press Cmd+K anytime to jump to search.',
    selector: '[data-tour="note-tags"]',
    icon: Hash,
  },
  {
    id: 'share',
    title: 'User Sharing & Access Control',
    description:
      'Click Share on any note you own to invite other BrainBook users by email with Read only or Can edit access. Only the owner can share, change access, or delete an item.',
    tip: 'Collaborators with Can edit can update text, toggle checklists, and adjust due dates.',
    selector: '[data-tour="note-share"]',
    icon: Share2,
  },
];

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function startAppTour() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(TOUR_EVENT_NAME));
  }
}

export function AppTour() {
  const [isOpen, setIsOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [highlightRect, setHighlightRect] = useState<HighlightRect | null>(null);

  const currentStep = TOUR_STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  const updateHighlight = useCallback(() => {
    if (!isOpen || typeof document === 'undefined') {
      setHighlightRect(null);
      return;
    }

    const el = document.querySelector(currentStep.selector);
    if (!el) {
      setHighlightRect(null);
      return;
    }

    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setHighlightRect(null);
      return;
    }

    const pad = 6;
    setHighlightRect({
      top: Math.max(8, rect.top - pad),
      left: Math.max(8, rect.left - pad),
      width: Math.min(window.innerWidth - 16, rect.width + pad * 2),
      height: rect.height + pad * 2,
    });
  }, [isOpen, currentStep.selector]);

  const closeTour = useCallback(() => {
    setIsOpen(false);
    setHighlightRect(null);
    try {
      window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    const handleStart = () => {
      setStepIndex(0);
      setIsOpen(true);
    };

    window.addEventListener(TOUR_EVENT_NAME, handleStart);
    return () => {
      window.removeEventListener(TOUR_EVENT_NAME, handleStart);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const rafId = window.requestAnimationFrame(updateHighlight);
    const timerId = window.setTimeout(updateHighlight, 250);
    window.addEventListener('resize', updateHighlight);
    window.addEventListener('scroll', updateHighlight, true);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeTour();
      } else if (e.key === 'ArrowRight') {
        if (stepIndex < TOUR_STEPS.length - 1) {
          setStepIndex((i) => i + 1);
        } else {
          closeTour();
        }
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        setStepIndex((i) => i - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', updateHighlight);
      window.removeEventListener('scroll', updateHighlight, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, stepIndex, updateHighlight, closeTour]);

  if (!isOpen) return null;

  const StepIcon = currentStep.icon;

  // Position tooltip below highlight if space permits, otherwise above, or centered fallback
  let tooltipStyle: React.CSSProperties | undefined;
  if (highlightRect && typeof window !== 'undefined') {
    const cardWidth = Math.min(360, window.innerWidth - 32);
    const preferredLeft = highlightRect.left;
    const clampedLeft = Math.max(
      16,
      Math.min(preferredLeft, window.innerWidth - cardWidth - 16)
    );
    const spaceBelow = window.innerHeight - (highlightRect.top + highlightRect.height);
    const top =
      spaceBelow >= 230
        ? highlightRect.top + highlightRect.height + 12
        : Math.max(16, highlightRect.top - 220);

    tooltipStyle = {
      position: 'fixed',
      top,
      left: clampedLeft,
      width: cardWidth,
    };
  }

  return (
    <div
      className="fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label={`App tour: ${currentStep.title}`}
      data-testid="app-tour-dialog"
    >
      {/* Dimmed backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px] transition-opacity"
        onClick={closeTour}
      />

      {/* Spotlight ring around target element when visible */}
      {highlightRect && (
        <div
          className="fixed rounded-2xl ring-2 ring-blue-500 ring-offset-2 ring-offset-transparent shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] pointer-events-none transition-all duration-200"
          style={{
            top: highlightRect.top,
            left: highlightRect.left,
            width: highlightRect.width,
            height: highlightRect.height,
          }}
        />
      )}

      {/* Tour Step Card */}
      <div
        style={tooltipStyle}
        className={`${
          tooltipStyle
            ? 'fixed'
            : 'fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-2rem)] max-w-sm'
        } z-[80] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-3.5 text-left`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 shrink-0">
              <StepIcon className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Step {stepIndex + 1} of {TOUR_STEPS.length}
              </p>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                {currentStep.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={closeTour}
            aria-label="Close tour"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {currentStep.description}
        </p>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 rounded-xl px-3 py-2 border border-slate-100 dark:border-slate-800">
          Tip: {currentStep.tip}
        </p>

        {/* Progress dots + navigation */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {TOUR_STEPS.map((step, idx) => (
              <span
                key={step.id}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIndex
                    ? 'w-4 bg-blue-600 dark:bg-blue-400'
                    : 'w-1.5 bg-slate-200 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  closeTour();
                } else {
                  setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
                }
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-2xs"
            >
              <span>{isLast ? 'Finish' : 'Next'}</span>
              {!isLast && <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
