'use client';

import { useState, useRef } from 'react';
import {
  Pin,
  Trash2,
  Tag,
  Loader2,
  Check,
  Edit2,
  X,
  Plus,
  CheckCircle2,
  Circle,
  Calendar,
  Archive,
  ArchiveRestore,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  GripVertical,
  CloudOff,
  Share2,
  Users,
  Eye,
} from 'lucide-react';
import { type NoteWithCategory, type NoteShareInfo } from '@/actions/notes';
import { type Category, type Label, LABEL_COLORS } from '@/db/schema';
import { stripHtml } from '@/lib/rich-text';
import { RichTextEditor } from './RichTextEditor';
import { RichTextContent } from './RichTextContent';
import { ShareModal } from './ShareModal';

interface NoteCardProps {
  note: NoteWithCategory;
  allCategories: Category[];
  allLabels: Label[];
  onDelete: (id: string) => Promise<void>;
  onPin: (id: string) => Promise<void>;
  onAssignCategory: (noteId: string, categoryId: string) => Promise<void>;
  onUpdateContent: (id: string, content: string) => Promise<void>;
  onToggleLabel: (noteId: string, labelId: string) => Promise<void>;
  onCreateLabelForNote: (noteId: string, name: string, color: string) => Promise<void>;
  onToggleComplete: (id: string) => Promise<void>;
  onToggleArchive: (id: string) => Promise<void>;
  onUpdateDueDate: (id: string, dateStr: string | null) => Promise<void>;
  isArchiveView?: boolean;
  isCompleting?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: (id: string) => void;
  isDraggable?: boolean;
  isDragging?: boolean;
  isOnline?: boolean;
  hasPendingSync?: boolean;
  onSharesChange?: (noteId: string, nextShares: NoteShareInfo[]) => void;
  onDragHandlePointerDown?: (e: React.PointerEvent, noteId: string) => void;
  onMovePriority?: (noteId: string, direction: 'up' | 'down') => void;
}

function formatRelativeTime(dateInput: Date | string): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 60) return 'Just now';
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours}h ago`;
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 7) return `${diffInDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatArchiveDate(dateInput: Date | string): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDueDate(dateInput: Date | string | null | undefined): {
  label: string;
  isOverdue: boolean;
  isToday: boolean;
} | null {
  if (!dateInput) return null;
  const target =
    typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)
      ? new Date(`${dateInput}T12:00:00`)
      : new Date(dateInput);
  const now = new Date();

  // Reset hours for day comparison
  const targetDateOnly = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  const nowDateOnly = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const diffTime = targetDateOnly.getTime() - nowDateOnly.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return { label: 'Due Today', isOverdue: false, isToday: true };
  } else if (diffDays === 1) {
    return { label: 'Due Tomorrow', isOverdue: false, isToday: false };
  } else if (diffDays < 0) {
    return {
      label: `Overdue (${target.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})`,
      isOverdue: true,
      isToday: false,
    };
  } else {
    return {
      label: `Due ${target.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
      isOverdue: false,
      isToday: false,
    };
  }
}

export function NoteCard({
  note,
  allCategories,
  allLabels,
  onDelete,
  onPin,
  onAssignCategory,
  onUpdateContent,
  onToggleLabel,
  onCreateLabelForNote,
  onToggleComplete,
  onToggleArchive,
  onUpdateDueDate,
  isArchiveView = false,
  isCompleting = false,
  isCollapsed = false,
  onToggleCollapse,
  isDraggable = false,
  isDragging = false,
  isOnline = true,
  hasPendingSync = false,
  onSharesChange,
  onDragHandlePointerDown,
  onMovePriority,
}: NoteCardProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [showCategoryMenu, setShowCategoryMenu] = useState(false);
  const [showLabelMenu, setShowLabelMenu] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);

  // Inline editing state
  const [isEditing, setIsEditing] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // New label creation inside popover
  const [newLabelName, setNewLabelName] = useState('');
  const [selectedColor, setSelectedColor] = useState<string>(LABEL_COLORS[0]);
  const [isCreatingLabel, setIsCreatingLabel] = useState(false);

  // Swipe to delete state (touch devices)
  const [swipeOffset, setSwipeOffset] = useState(0);
  const swipeOffsetRef = useRef(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete(note.id);
    } catch {
      setIsDeleting(false);
    }
  };

  const handleSelectCategory = async (catId: string) => {
    setShowCategoryMenu(false);
    await onAssignCategory(note.id, catId);
  };

  const handleSaveEdit = async (nextContent: string) => {
    const trimmed = nextContent.trim();
    if (!stripHtml(trimmed).trim() || isSavingEdit) return;

    if (trimmed === note.content) {
      setIsEditing(false);
      return;
    }

    try {
      setIsSavingEdit(true);
      await onUpdateContent(note.id, trimmed);
      setIsEditing(false);
    } catch (err) {
      console.error('Failed to update note content:', err);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleCreateLabel = async () => {
    const trimmed = newLabelName.trim().toLowerCase().replace(/\s+/g, '-');
    if (!trimmed || isCreatingLabel) return;

    try {
      setIsCreatingLabel(true);
      await onCreateLabelForNote(note.id, trimmed, selectedColor);
      setNewLabelName('');
    } catch (err) {
      console.error('Failed to create and assign label:', err);
    } finally {
      setIsCreatingLabel(false);
    }
  };

  // Touch swipe handlers (owner only)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (!isOwner || showShareModal) return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    swipeOffsetRef.current = 0;
    setIsSwiping(false);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isOwner || showShareModal) return;
    if (touchStartX.current === null || touchStartY.current === null) return;

    const diffX = e.touches[0].clientX - touchStartX.current;
    const diffY = e.touches[0].clientY - touchStartY.current;

    // Only swipe if mostly horizontal
    if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 10) {
      if (diffX < 0) {
        // Swiping left (reveal trash)
        const nextOffset = Math.max(diffX, -110);
        swipeOffsetRef.current = nextOffset;
        setSwipeOffset(nextOffset);
        setIsSwiping(true);
      }
    }
  };

  const handleTouchEnd = () => {
    if (swipeOffsetRef.current < -80) {
      swipeOffsetRef.current = -120;
      setSwipeOffset(-120);
      handleDelete();
    } else {
      swipeOffsetRef.current = 0;
      setSwipeOffset(0);
    }
    touchStartX.current = null;
    touchStartY.current = null;
    setIsSwiping(false);
  };

  const accessRole = note.accessRole ?? 'owner';
  const isOwner = accessRole === 'owner';
  const canEdit = isOwner || accessRole === 'edit';
  const shares = note.shares ?? [];
  const ownerDisplay =
    note.owner?.displayName || note.owner?.email || 'Another user';

  const isClassifying = note.aiStatus === 'pending';
  const isOfflinePending = hasPendingSync || note.id.startsWith('offline-');
  const assignedLabelIds = new Set((note.labels || []).map((l) => l.id));

  // Determine if this is a TODO note (category === 'todo', or has due date, or completed)
  const isTodo =
    note.category?.name.toLowerCase() === 'todo' ||
    Boolean(note.dueDate) ||
    note.isCompleted;

  const dueInfo = formatDueDate(note.dueDate);

  // Quick date helper (uses local noon so UTC conversion never shifts the calendar day)
  const handleSetQuickDate = async (daysFromNow: number | null) => {
    setShowDatePicker(false);
    if (daysFromNow === null) {
      await onUpdateDueDate(note.id, null);
      return;
    }
    const d = new Date();
    const targetNoon = new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate() + daysFromNow,
      12,
      0,
      0
    );
    await onUpdateDueDate(note.id, targetNoon.toISOString());
  };

  return (
    <div
      className={`relative rounded-2xl ${
        isSwiping || swipeOffset !== 0 ? 'overflow-hidden' : ''
      }`}
      data-note-id={note.id}
    >
      {/* Background Action for Swipe to Delete */}
      <div
        className={`absolute inset-0 bg-red-600 flex items-center justify-end pr-6 text-white rounded-2xl transition-opacity ${
          swipeOffset < -2 ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-1.5 font-medium text-xs">
          <Trash2 className="w-4 h-4 animate-bounce" />
          <span>Delete</span>
        </div>
      </div>

      {/* Foreground Card */}
      <div
        data-testid="note-card-body"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: `translateX(${swipeOffset}px)`,
          transition: isSwiping ? 'none' : 'transform 0.2s ease-out',
        }}
        className={`group relative rounded-2xl transition-all duration-200 border ${isCollapsed && !isEditing ? 'px-3 py-2.5 sm:px-4 sm:py-3' : 'p-4 sm:p-5'
          } ${isDragging
            ? 'bg-white dark:bg-slate-900 border-blue-500 shadow-2xl ring-2 ring-blue-500/30 scale-[1.01]'
            : isCompleting
              ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/40 opacity-50 scale-[0.98]'
              : note.isPinned && !isArchiveView
                ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200/90 dark:border-amber-900/40 shadow-xs'
                : note.isCompleted
                  ? 'bg-slate-50/80 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800/70'
                  : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 shadow-xs hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700'
          }`}
      >
        {isCollapsed && !isEditing ? (
          /* Compact Collapsed Row */
          <div className="flex items-center gap-2 min-w-0">
            {isDraggable && onDragHandlePointerDown && (
              <button
                type="button"
                onPointerDown={(e) => onDragHandlePointerDown(e, note.id)}
                onTouchStart={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    onMovePriority?.(note.id, 'up');
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    onMovePriority?.(note.id, 'down');
                  }
                }}
                className="p-1 -ml-1 rounded-md text-slate-300 dark:text-slate-600 hover:text-slate-500 dark:hover:text-slate-400 cursor-grab active:cursor-grabbing touch-none shrink-0"
                title="Drag to reorder priority (or use Up/Down arrows)"
                aria-label="Drag to reorder priority"
              >
                <GripVertical className="w-4 h-4" />
              </button>
            )}

            {isOwner ? (
              <button
                onClick={() => onToggleComplete(note.id)}
                disabled={isCompleting}
                className="group/check p-0.5 text-slate-300 dark:text-slate-600 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors shrink-0"
                title={
                  note.isCompleted
                    ? 'Mark incomplete & restore to feed'
                    : 'Strike & complete (moves to Archive)'
                }
              >
                {note.isCompleted || isCompleting ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 fill-emerald-50 dark:fill-emerald-950/40" />
                ) : (
                  <span className="relative block w-4 h-4">
                    <Circle className="w-4 h-4 group-hover/check:opacity-0 transition-opacity" />
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute inset-0 opacity-0 group-hover/check:opacity-100 transition-opacity" />
                  </span>
                )}
              </button>
            ) : (
              <span
                className="p-0.5 text-indigo-500 shrink-0"
                title={`Shared by ${ownerDisplay}`}
              >
                <Users className="w-3.5 h-3.5" />
              </span>
            )}

            <button
              type="button"
              onClick={() => onToggleCollapse?.(note.id)}
              className={`flex-1 min-w-0 text-left text-sm truncate transition-colors ${note.isCompleted || isCompleting
                ? 'line-through text-slate-400 dark:text-slate-500'
                : 'text-slate-800 dark:text-slate-100'
                }`}
              title="Click to expand"
            >
              {stripHtml(note.content)}
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              {note.isPinned && !isArchiveView && (
                <Pin className="w-3 h-3 text-amber-500 fill-amber-500" />
              )}
              {dueInfo && !note.isCompleted && (
                <span
                  className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${dueInfo.isOverdue
                    ? 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400'
                    : dueInfo.isToday
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                      : 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                    }`}
                >
                  {dueInfo.label}
                </span>
              )}
              {note.labels && note.labels.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-medium">
                  #{note.labels.length}
                </span>
              )}
              {!isOwner && (
                <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300">
                  {accessRole === 'edit' ? 'Can edit' : 'View only'}
                </span>
              )}
              {isOwner && shares.length > 0 && (
                <span
                  title={`Shared with ${shares.length}`}
                  className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300 font-medium"
                >
                  <Users className="w-2.5 h-2.5" />
                  <span>{shares.length}</span>
                </span>
              )}
              {isOfflinePending && (
                <span
                  title="Pending sync"
                  className="inline-flex items-center text-amber-500"
                >
                  <CloudOff className="w-3.5 h-3.5" />
                </span>
              )}
              {isClassifying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
              ) : note.category ? (
                <span
                  className="text-sm leading-none"
                  title={note.category.name}
                >
                  {note.category.emoji}
                </span>
              ) : null}

              {onToggleCollapse && (
                <button
                  type="button"
                  onClick={() => onToggleCollapse(note.id)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  title="Expand card"
                  aria-label="Expand card"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Header Row: drag, complete/shared, category description, and quick actions */}
            {!isEditing && (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 relative">
                  {isDraggable && onDragHandlePointerDown && (
                    <button
                      type="button"
                      onPointerDown={(e) => onDragHandlePointerDown(e, note.id)}
                      onTouchStart={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          onMovePriority?.(note.id, 'up');
                        } else if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          onMovePriority?.(note.id, 'down');
                        }
                      }}
                      className="p-0.5 -ml-1 rounded-md text-slate-300 dark:text-slate-600 sm:opacity-0 sm:group-hover:opacity-100 max-sm:opacity-75 hover:text-slate-600 dark:hover:text-slate-300 cursor-grab active:cursor-grabbing touch-none transition-opacity shrink-0"
                      title="Drag to reorder priority (or use Up/Down arrows)"
                      aria-label="Drag to reorder priority"
                    >
                      <GripVertical className="w-4 h-4" />
                    </button>
                  )}

                  {/* Strike / Move to Complete button (owner only) */}
                  {isOwner ? (
                    <button
                      onClick={() => onToggleComplete(note.id)}
                      disabled={isCompleting}
                      className="group/check p-0.5 text-slate-300 dark:text-slate-600 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors shrink-0"
                      title={
                        note.isCompleted
                          ? 'Mark incomplete & restore to feed'
                          : 'Strike & complete (moves to Archive)'
                      }
                      aria-label={
                        note.isCompleted
                          ? 'Mark incomplete and restore to active feed'
                          : 'Complete and archive note'
                      }
                    >
                      {note.isCompleted || isCompleting ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-500 fill-emerald-50 dark:fill-emerald-950/40" />
                      ) : (
                        <span className="relative block w-5 h-5">
                          <Circle className="w-5 h-5 group-hover/check:opacity-0 transition-opacity" />
                          <CheckCircle2 className="w-5 h-5 text-emerald-500 absolute inset-0 opacity-0 group-hover/check:opacity-100 transition-opacity" />
                        </span>
                      )}
                    </button>
                  ) : (
                    <span
                      className="p-0.5 text-indigo-500 shrink-0"
                      title={`Shared by ${ownerDisplay}`}
                    >
                      <Users className="w-4 h-4" />
                    </span>
                  )}

                  {/* Category / Description Chip */}
                  {isClassifying ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 animate-pulse truncate">
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      <span>Classifying...</span>
                    </span>
                  ) : note.category ? (
                    isOwner ? (
                      <button
                        onClick={() => setShowCategoryMenu(!showCategoryMenu)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors truncate"
                        title="Click to change category"
                      >
                        <span>{note.category.emoji}</span>
                        <span className="capitalize truncate">{note.category.name}</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 truncate">
                        <span>{note.category.emoji}</span>
                        <span className="capitalize truncate">{note.category.name}</span>
                      </span>
                    )
                  ) : isOwner ? (
                    <button
                      onClick={() => setShowCategoryMenu(!showCategoryMenu)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
                    >
                      <Tag className="w-3 h-3" />
                      <span>Tag category</span>
                    </button>
                  ) : null}

                  {/* Category Change Dropdown (Owner only) */}
                  {isOwner && showCategoryMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setShowCategoryMenu(false)}
                      />
                      <div className="absolute left-0 top-full mt-1.5 w-44 max-h-56 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-1 z-40">
                        <div className="px-2 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                          Select Category
                        </div>
                        {allCategories.map((c) => (
                          <button
                            key={c.id}
                            onClick={() => handleSelectCategory(c.id)}
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors capitalize text-left"
                          >
                            <span>{c.emoji}</span>
                            <span>{c.name}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Top-Right Quick Actions */}
                <div className="flex items-center gap-0.5 shrink-0">
                  {onToggleCollapse && (
                    <button
                      type="button"
                      onClick={() => onToggleCollapse(note.id)}
                      className="p-1.5 rounded-lg text-slate-300 dark:text-slate-600 sm:opacity-0 sm:group-hover:opacity-100 max-sm:opacity-75 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                      title="Collapse card"
                      aria-label="Collapse card"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {canEdit && (
                    <button
                      onClick={() => setIsEditing(true)}
                      className="p-1.5 rounded-lg text-slate-300 dark:text-slate-600 sm:opacity-0 sm:group-hover:opacity-100 max-sm:opacity-75 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                      title="Edit note"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Share & Manage Access Button (Owner only) */}
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setShowShareModal(true)}
                      className={`p-1.5 rounded-lg transition-all ${
                        shares.length > 0
                          ? 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                          : 'text-slate-300 dark:text-slate-600 sm:opacity-0 sm:group-hover:opacity-100 max-sm:opacity-75 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Share & manage access"
                      aria-label="Share note"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Archive / Restore Button (Owner only) */}
                  {isOwner && (
                    <button
                      onClick={() => onToggleArchive(note.id)}
                      className={`p-1.5 rounded-lg transition-colors ${note.isArchived
                        ? 'text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                        : 'text-slate-300 dark:text-slate-600 sm:opacity-0 sm:group-hover:opacity-100 max-sm:opacity-75 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      title={note.isArchived ? 'Restore to active notes' : 'Archive note'}
                    >
                      {note.isArchived ? (
                        <ArchiveRestore className="w-3.5 h-3.5" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}

                  {isOwner && !isArchiveView && (
                    <button
                      onClick={() => onPin(note.id)}
                      className={`p-1.5 rounded-lg transition-colors ${note.isPinned
                        ? 'text-amber-500 hover:bg-amber-100 dark:hover:bg-amber-950/40'
                        : 'text-slate-300 dark:text-slate-600 sm:opacity-0 sm:group-hover:opacity-100 max-sm:opacity-75 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      title={note.isPinned ? 'Unpin note' : 'Pin to top'}
                    >
                      <Pin className={`w-3.5 h-3.5 ${note.isPinned ? 'fill-amber-500' : ''}`} />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Content Container: full card width separate from header */}
            <div className={isEditing ? 'w-full' : 'mt-2.5 w-full'}>
              {isEditing && canEdit ? (
                <RichTextEditor
                  initialContent={note.content}
                  isSaving={isSavingEdit}
                  isOnline={isOnline}
                  onSave={handleSaveEdit}
                  onCancel={() => setIsEditing(false)}
                />
              ) : (
                <div className="w-full min-w-0">
                  <RichTextContent
                    content={note.content}
                    isStrikethrough={note.isCompleted || isCompleting}
                    readOnly={!canEdit}
                    onClick={canEdit ? () => setIsEditing(true) : undefined}
                    onToggleTaskCheckbox={
                      canEdit
                        ? (updatedHtml) => {
                            void onUpdateContent(note.id, updatedHtml);
                          }
                        : undefined
                    }
                  />

                  {/* Due Date Badge for TODOs */}
                  {isTodo && (canEdit || Boolean(note.dueDate)) && (
                    <div className="mt-2 flex items-center gap-2">
                      <div className="relative">
                        {canEdit ? (
                          <button
                            onClick={() => setShowDatePicker(!showDatePicker)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${dueInfo?.isOverdue && !note.isCompleted
                              ? 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400 border border-red-200 dark:border-red-900/60'
                              : dueInfo?.isToday && !note.isCompleted
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60'
                                : note.dueDate
                                  ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                              }`}
                            title="Set due date"
                          >
                            {dueInfo?.isOverdue && !note.isCompleted ? (
                              <AlertCircle className="w-3 h-3 text-red-500" />
                            ) : (
                              <Calendar className="w-3 h-3" />
                            )}
                            <span>{dueInfo ? dueInfo.label : 'Add due date'}</span>
                          </button>
                        ) : dueInfo ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${dueInfo.isOverdue && !note.isCompleted
                              ? 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400 border border-red-200 dark:border-red-900/60'
                              : dueInfo.isToday && !note.isCompleted
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60'
                                : 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                              }`}
                          >
                            <Calendar className="w-3 h-3" />
                            <span>{dueInfo.label}</span>
                          </span>
                        ) : null}

                        {/* Date Picker Popover */}
                        {canEdit && showDatePicker && (
                          <>
                            <div
                              className="fixed inset-0 z-30"
                              onClick={() => setShowDatePicker(false)}
                            />
                            <div className="absolute left-0 top-full mt-1.5 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-2 z-40 space-y-1.5 text-xs">
                              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-1">
                                Due Date
                              </div>
                              <button
                                onClick={() => handleSetQuickDate(0)}
                                className="w-full text-left px-2 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                              >
                                Today
                              </button>
                              <button
                                onClick={() => handleSetQuickDate(1)}
                                className="w-full text-left px-2 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                              >
                                Tomorrow
                              </button>
                              <button
                                onClick={() => handleSetQuickDate(7)}
                                className="w-full text-left px-2 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                              >
                                Next Week
                              </button>
                              <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                                <input
                                  type="date"
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      const [y, m, d] = e.target.value.split('-').map(Number);
                                      const localNoon = new Date(y, m - 1, d, 12, 0, 0);
                                      onUpdateDueDate(note.id, localNoon.toISOString());
                                      setShowDatePicker(false);
                                    }
                                  }}
                                  className="w-full px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                                />
                              </div>
                              {note.dueDate && (
                                <button
                                  onClick={() => handleSetQuickDate(null)}
                                  className="w-full text-left px-2 py-1 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px]"
                                >
                                  Clear due date
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Labels / Tags Row */}
            {((note.labels && note.labels.length > 0) || (isOwner && !isEditing)) && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                {note.labels?.map((label) => (
                  <span
                    key={label.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-white shadow-2xs group/tag"
                    style={{ backgroundColor: label.color }}
                  >
                    <span>#{label.name}</span>
                    {isOwner && (
                      <button
                        onClick={() => onToggleLabel(note.id, label.id)}
                        className="hover:bg-black/25 rounded-full p-0.5 transition-colors"
                        title="Remove tag"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </span>
                ))}

                {/* Add Tag Button (Owner only) */}
                {isOwner && (
                <div className="relative">
                  <button
                    onClick={() => setShowLabelMenu(!showLabelMenu)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 transition-colors"
                    title="Add tag"
                  >
                    <Plus className="w-2.5 h-2.5" />
                    <span>Tag</span>
                  </button>

                  {/* Tag Selection Popover */}
                  {showLabelMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setShowLabelMenu(false)}
                      />
                      <div className="absolute left-0 bottom-full mb-1.5 w-56 max-h-72 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-2 z-40 space-y-2 text-xs">
                        <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-1">
                          Assign Tags
                        </div>

                        <div className="max-h-36 overflow-y-auto space-y-1">
                          {allLabels.length === 0 ? (
                            <p className="text-[11px] text-slate-400 px-1 py-1">
                              No tags created yet.
                            </p>
                          ) : (
                            allLabels.map((lbl) => {
                              const isAssigned = assignedLabelIds.has(lbl.id);
                              return (
                                <button
                                  key={lbl.id}
                                  onClick={() => onToggleLabel(note.id, lbl.id)}
                                  className="w-full flex items-center justify-between px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left transition-colors"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{ backgroundColor: lbl.color }}
                                    />
                                    <span className="text-slate-800 dark:text-slate-200">
                                      #{lbl.name}
                                    </span>
                                  </div>
                                  {isAssigned && (
                                    <Check className="w-3.5 h-3.5 text-blue-600" />
                                  )}
                                </button>
                              );
                            })
                          )}
                        </div>

                        {/* Create New Label inline */}
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                          <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-1">
                            New Tag
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={newLabelName}
                              onChange={(e) => setNewLabelName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleCreateLabel();
                                }
                              }}
                              placeholder="e.g. weekly-shop"
                              className="w-full px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none"
                            />
                            <button
                              onClick={handleCreateLabel}
                              disabled={!newLabelName.trim() || isCreatingLabel}
                              className="px-2 py-1 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 text-[11px] shrink-0"
                            >
                              {isCreatingLabel ? '...' : 'Add'}
                            </button>
                          </div>

                          {/* Color Palette Dots */}
                          <div className="flex items-center gap-1 px-1 pt-1">
                            {LABEL_COLORS.slice(0, 7).map((color) => (
                              <button
                                key={color}
                                onClick={() => setSelectedColor(color)}
                                className={`w-3.5 h-3.5 rounded-full transition-transform ${selectedColor === color
                                  ? 'scale-125 ring-2 ring-offset-1 ring-blue-500'
                                  : 'opacity-80 hover:opacity-100'
                                  }`}
                                style={{ backgroundColor: color }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
                )}
              </div>
            )}

            {/* Footer: Timestamp, Sharing Badges, Sync Status, Delete */}
            <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex flex-wrap items-center gap-2 relative">
                {/* Timestamp */}
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  {isArchiveView
                    ? `${note.isCompleted ? 'Completed' : 'Archived'} · ${formatArchiveDate(note.updatedAt)}`
                    : formatRelativeTime(note.createdAt)}
                </span>

                {isOwner && shares.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowShareModal(true)}
                    data-testid="owner-shared-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/60 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                    title="Manage shared access"
                  >
                    <Users className="w-2.5 h-2.5" />
                    <span>Shared ({shares.length})</span>
                  </button>
                )}

                {!isOwner && (
                  <span
                    data-testid="shared-access-badge"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                      accessRole === 'edit'
                        ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                    title={`Shared by ${ownerDisplay}`}
                  >
                    {accessRole === 'edit' ? (
                      <Edit2 className="w-2.5 h-2.5" />
                    ) : (
                      <Eye className="w-2.5 h-2.5" />
                    )}
                    <span>
                      Shared by {ownerDisplay} ·{' '}
                      {accessRole === 'edit' ? 'Can edit' : 'View only'}
                    </span>
                  </span>
                )}

                {isOfflinePending && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60"
                    title="Saved locally in IndexedDB; will sync automatically when online"
                  >
                    <CloudOff className="w-2.5 h-2.5" />
                    <span>Pending sync</span>
                  </span>
                )}
              </div>

              {/* Delete button (Owner only) */}
              {isOwner && (
                <button
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="p-1.5 rounded-lg text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 sm:opacity-0 max-sm:opacity-70 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 transition-all"
                  title="Delete note"
                >
                  {isDeleting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {isOwner && showShareModal && (
        <ShareModal
          noteId={note.id}
          shares={shares}
          isOnline={isOnline}
          onClose={() => setShowShareModal(false)}
          onSharesChange={(id, nextShares) => {
            onSharesChange?.(id, nextShares);
          }}
        />
      )}
    </div>
  );
}
