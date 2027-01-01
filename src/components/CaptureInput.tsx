'use client';

import { useState, useRef, useEffect } from 'react';
import { ArrowUp, CloudOff, Loader2, Pilcrow } from 'lucide-react';
import { RichTextEditor } from './RichTextEditor';
import { stripHtml } from '@/lib/rich-text';

interface CaptureInputProps {
  onCapture: (content: string) => Promise<void>;
  isOnline?: boolean;
  disabled?: boolean;
  disabledMessage?: string;
}

export function CaptureInput({
  onCapture,
  isOnline = true,
  disabled = false,
  disabledMessage,
}: CaptureInputProps) {
  const [content, setContent] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [isRichMode, setIsRichMode] = useState(false);
  const [richInitialContent, setRichInitialContent] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isSubmitting = pendingCount > 0;

  // Auto focus on mount
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  // Auto resize textarea
  useEffect(() => {
    if (isRichMode) return;
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    }
  }, [content, isRichMode]);

  const handleSubmit = async () => {
    if (disabled) return;
    const rawValue = textareaRef.current?.value ?? content;
    const trimmed = rawValue.trim();
    if (!trimmed) return;

    setContent('');
    if (textareaRef.current) {
      textareaRef.current.value = '';
      textareaRef.current.style.height = 'auto';
    }

    setPendingCount((c) => c + 1);
    try {
      await onCapture(trimmed);
    } catch (err) {
      console.error('Failed to save note:', err);
      // Restore content on failure so user doesn't lose thoughts
      setContent((prev) => prev || trimmed);
    } finally {
      setPendingCount((c) => Math.max(0, c - 1));
      textareaRef.current?.focus();
    }
  };

  const handleRichSave = async (htmlContent: string) => {
    if (disabled) return;
    const trimmed = htmlContent.trim();
    if (!stripHtml(trimmed).trim()) return;

    setPendingCount((c) => c + 1);
    try {
      await onCapture(trimmed);
      setContent('');
      setRichInitialContent('');
      setIsRichMode(false);
    } catch (err) {
      console.error('Failed to save rich note:', err);
      setRichInitialContent(trimmed);
    } finally {
      setPendingCount((c) => Math.max(0, c - 1));
    }
  };

  const handleOpenRichMode = () => {
    if (disabled) return;
    const draft = textareaRef.current?.value ?? content;
    setRichInitialContent(draft);
    setIsRichMode(true);
  };

  const handleCancelRichMode = () => {
    setIsRichMode(false);
    setRichInitialContent('');
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter') {
      if (e.shiftKey) {
        // Shift+Enter creates a new line
        return;
      }
      // Enter or Cmd/Ctrl+Enter submits
      e.preventDefault();
      void handleSubmit();
    }
  };

  if (isRichMode) {
    return (
      <div
        data-testid="rich-capture-container"
        className={`relative w-full rounded-2xl bg-white dark:bg-slate-900 border shadow-sm transition-all duration-200 p-2 sm:p-3 ${
          isOnline
            ? 'border-slate-200 dark:border-slate-800'
            : 'border-amber-300/90 dark:border-amber-800/80'
        }`}
      >
        <RichTextEditor
          initialContent={richInitialContent}
          isSaving={isSubmitting}
          isOnline={isOnline}
          placeholder="What's on your mind? Format with bold, lists, checklists, or links..."
          ariaLabel="New note content"
          saveLabel="Save note"
          onSave={handleRichSave}
          onCancel={handleCancelRichMode}
        />
      </div>
    );
  }

  return (
    <div
      data-tour="capture-input"
      className={`relative w-full rounded-2xl bg-white dark:bg-slate-900 border shadow-sm focus-within:shadow-md transition-all duration-200 p-2 sm:p-3 ${
        isOnline
          ? 'border-slate-200 dark:border-slate-800 focus-within:border-blue-500 dark:focus-within:border-blue-500'
          : 'border-amber-300/90 dark:border-amber-800/80 focus-within:border-amber-500 dark:focus-within:border-amber-500'
      }`}
    >
      <textarea
        ref={textareaRef}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        placeholder={
          disabled
            ? disabledMessage || 'Active item limit reached.'
            : "What's on your mind? (Hit Enter to save)"
        }
        rows={1}
        className="w-full resize-none bg-transparent px-2 py-1 text-base sm:text-lg text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none max-h-44 disabled:opacity-60 disabled:cursor-not-allowed"
      />
      <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 px-1">
        <div className="flex items-center gap-2 min-w-0">
          {!isOnline && (
            <span
              data-testid="capture-offline-indicator"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 shrink-0"
            >
              <CloudOff className="w-3 h-3" />
              <span>Offline · Saved locally</span>
            </span>
          )}
          <span className="text-xs text-slate-400 dark:text-slate-500 hidden sm:inline truncate">
            <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-sans text-[11px]">
              ⏎
            </kbd>{' '}
            to save, <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-sans text-[11px]">Shift+⏎</kbd> for new line
          </span>
          {isOnline && (
            <span className="text-xs text-slate-400 sm:hidden">
              Tap send to save
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleOpenRichMode}
            disabled={disabled}
            data-testid="toggle-rich-capture"
            data-tour="rich-capture"
            title="Switch to WYSIWYG editor"
            aria-label="Open rich text editor"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-full text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Pilcrow className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Format</span>
          </button>

          <button
            onClick={() => void handleSubmit()}
            disabled={disabled || !content.trim()}
            className={`flex items-center justify-center w-8 h-8 rounded-full transition-all duration-150 shrink-0 ${!disabled && content.trim()
              ? isOnline
                ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                : 'bg-amber-600 text-white hover:bg-amber-700 shadow-sm'
              : 'bg-slate-100 text-slate-300 dark:bg-slate-800 dark:text-slate-600 cursor-not-allowed'
              }`}
            aria-label="Save note"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
            ) : (
              <ArrowUp className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
