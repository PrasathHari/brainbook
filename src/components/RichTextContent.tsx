'use client';

import { useMemo } from 'react';
import {
  isHtmlContent,
  sanitizeRichHtml,
  toggleTaskCheckboxInHtml,
} from '@/lib/rich-text';

interface RichTextContentProps {
  content: string;
  isStrikethrough?: boolean;
  readOnly?: boolean;
  onClick?: () => void;
  onToggleTaskCheckbox?: (updatedHtml: string) => void;
}

export function RichTextContent({
  content,
  isStrikethrough = false,
  readOnly = false,
  onClick,
  onToggleTaskCheckbox,
}: RichTextContentProps) {
  const isHtml = isHtmlContent(content);
  const sanitizedHtml = useMemo(
    () => (isHtml ? sanitizeRichHtml(content) : ''),
    [content, isHtml]
  );

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    // Allow clicking links directly without triggering edit mode
    if (target.closest('a')) {
      e.stopPropagation();
      return;
    }

    if (readOnly) {
      return;
    }

    // Handle interactive checklist checkboxes right in view mode
    const checkbox = target.closest('input[type="checkbox"]') as HTMLInputElement | null;
    if (checkbox && isHtml && onToggleTaskCheckbox) {
      e.stopPropagation();
      const allCheckboxes = Array.from(
        e.currentTarget.querySelectorAll('ul[data-type="taskList"] input[type="checkbox"]')
      );
      const index = allCheckboxes.indexOf(checkbox);
      if (index !== -1) {
        const updatedHtml = toggleTaskCheckboxInHtml(content, index);
        onToggleTaskCheckbox(updatedHtml);
      }
      return;
    }

    onClick?.();
  };

  const baseClass = `text-sm sm:text-base font-normal leading-relaxed transition-all ${
    readOnly
      ? 'cursor-default [&_input[type="checkbox"]]:pointer-events-none [&_input[type="checkbox"]]:opacity-75'
      : 'cursor-pointer hover:opacity-90'
  } ${
    isStrikethrough
      ? 'line-through text-slate-400 dark:text-slate-500'
      : 'text-slate-800 dark:text-slate-100'
  }`;

  if (!isHtml) {
    return (
      <div
        onClick={handleContainerClick}
        title={readOnly ? undefined : 'Click to edit note'}
        className={`${baseClass} whitespace-pre-wrap break-words`}
      >
        {content}
      </div>
    );
  }

  return (
    <div
      onClick={handleContainerClick}
      title={readOnly ? undefined : 'Click to edit note'}
      className={`brainbook-prose ${baseClass}`}
      dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
    />
  );
}
