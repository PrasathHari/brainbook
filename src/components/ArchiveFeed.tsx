'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { type NoteWithCategory, type NoteShareInfo } from '@/actions/notes';
import { type Category, type Label } from '@/db/schema';
import { NoteCard } from './NoteCard';
import { SearchBar } from './SearchBar';
import { stripHtml } from '@/lib/rich-text';
import {
  ARCHIVE_WARNING_THRESHOLD,
  LIMIT_ERRORS,
  MAX_ACTIVE_ITEMS,
  MAX_ARCHIVED_ITEMS,
} from '@/lib/limits';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  X,
} from 'lucide-react';
import {
  deleteNote,
  togglePin,
  assignCategory,
  updateNote,
  toggleComplete,
  toggleArchive,
  updateDueDate,
} from '@/actions/notes';
import {
  addLabelToNote,
  removeLabelFromNote,
  createLabel,
} from '@/actions/labels';

interface ArchiveFeedProps {
  initialNotes: NoteWithCategory[];
  categories: Category[];
  initialLabels: Label[];
  initialActiveCount?: number;
}

export function ArchiveFeed({
  initialNotes,
  categories,
  initialLabels,
  initialActiveCount = 0,
}: ArchiveFeedProps) {
  const [notes, setNotes] = useState<NoteWithCategory[]>(initialNotes);
  const [prevInitialNotes, setPrevInitialNotes] = useState(initialNotes);
  const [labels, setLabels] = useState<Label[]>(initialLabels);
  const [prevInitialLabels, setPrevInitialLabels] = useState(initialLabels);
  const [activeCount, setActiveCount] = useState(initialActiveCount);
  const [prevActiveCount, setPrevActiveCount] = useState(initialActiveCount);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [defaultCollapsed, setDefaultCollapsed] = useState(false);
  const [collapseOverrides, setCollapseOverrides] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();
  const router = useRouter();

  if (initialNotes !== prevInitialNotes) {
    setPrevInitialNotes(initialNotes);
    setNotes(initialNotes);
  }

  if (initialLabels !== prevInitialLabels) {
    setPrevInitialLabels(initialLabels);
    setLabels(initialLabels);
  }

  if (initialActiveCount !== prevActiveCount) {
    setPrevActiveCount(initialActiveCount);
    setActiveCount(initialActiveCount);
  }

  const handleDelete = async (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
    await deleteNote(id);
    startTransition(() => {
      router.refresh();
    });
  };

  const handlePin = async (id: string) => {
    await togglePin(id);
    startTransition(() => {
      router.refresh();
    });
  };

  const handleUpdateContent = async (id: string, content: string) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, content } : n))
    );
    await updateNote(id, content);
    startTransition(() => {
      router.refresh();
    });
  };

  const handleToggleComplete = async (noteId: string) => {
    // In archive view, toggling completion restores incomplete notes to active view,
    // or marks an uncompleted archived note as completed.
    const target = notes.find((n) => n.id === noteId);
    const prevNotes = notes;
    if (target?.isCompleted) {
      if (activeCount >= MAX_ACTIVE_ITEMS) {
        setLimitError(
          `Maximum of ${MAX_ACTIVE_ITEMS} active items reached. Delete or archive an active item before restoring.`
        );
        return;
      }
      setLimitError(null);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      setActiveCount((c) => c + 1);
    } else {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === noteId ? { ...n, isCompleted: true, updatedAt: new Date() } : n
        )
      );
    }

    try {
      await toggleComplete(noteId);
    } catch (err) {
      setNotes(prevNotes);
      if (target?.isCompleted) {
        setActiveCount((c) => Math.max(0, c - 1));
      }
      if (err instanceof Error && err.message.includes(LIMIT_ERRORS.ACTIVE_FULL)) {
        setLimitError(
          `Maximum of ${MAX_ACTIVE_ITEMS} active items reached. Delete or archive an active item before restoring.`
        );
      }
    }
    startTransition(() => {
      router.refresh();
    });
  };

  const handleToggleArchive = async (noteId: string) => {
    if (activeCount >= MAX_ACTIVE_ITEMS) {
      setLimitError(
        `Maximum of ${MAX_ACTIVE_ITEMS} active items reached. Delete or archive an active item before restoring.`
      );
      return;
    }

    setLimitError(null);
    const prevNotes = notes;
    // Restoring removes it from Archive and sends it back to main view
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    setActiveCount((c) => c + 1);
    try {
      await toggleArchive(noteId);
    } catch (err) {
      setNotes(prevNotes);
      setActiveCount((c) => Math.max(0, c - 1));
      if (err instanceof Error && err.message.includes(LIMIT_ERRORS.ACTIVE_FULL)) {
        setLimitError(
          `Maximum of ${MAX_ACTIVE_ITEMS} active items reached. Delete or archive an active item before restoring.`
        );
      }
    }
    startTransition(() => {
      router.refresh();
    });
  };

  const handleUpdateDueDate = async (noteId: string, dueDate: string | null) => {
    setNotes((prev) =>
      prev.map((n) =>
        n.id === noteId
          ? { ...n, dueDate: dueDate ? new Date(dueDate) : null }
          : n
      )
    );
    await updateDueDate(noteId, dueDate);
    startTransition(() => {
      router.refresh();
    });
  };

  const handleToggleLabel = async (noteId: string, labelId: string) => {
    const targetNote = notes.find((n) => n.id === noteId);
    if (!targetNote) return;

    const hasLabel = (targetNote.labels || []).some((l) => l.id === labelId);
    const labelObj = labels.find((l) => l.id === labelId);

    if (hasLabel) {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === noteId
            ? { ...n, labels: (n.labels || []).filter((l) => l.id !== labelId) }
            : n
        )
      );
      await removeLabelFromNote(noteId, labelId);
    } else if (labelObj) {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === noteId ? { ...n, labels: [...(n.labels || []), labelObj] } : n
        )
      );
      await addLabelToNote(noteId, labelId);
    }

    startTransition(() => {
      router.refresh();
    });
  };

  const handleCreateLabelForNote = async (
    noteId: string,
    name: string,
    color: string
  ) => {
    const newLbl = await createLabel(name, color);
    setLabels((prev) =>
      prev.some((l) => l.id === newLbl.id) ? prev : [...prev, newLbl]
    );

    setNotes((prev) =>
      prev.map((n) =>
        n.id === noteId ? { ...n, labels: [...(n.labels || []), newLbl] } : n
      )
    );

    await addLabelToNote(noteId, newLbl.id);
    startTransition(() => {
      router.refresh();
    });
  };

  const handleAssignCategory = async (noteId: string, categoryId: string) => {
    const matchedCategory = categories.find((c) => c.id === categoryId);
    setNotes((prev) =>
      prev.map((n) =>
        n.id === noteId
          ? { ...n, categoryId, category: matchedCategory || null }
          : n
      )
    );
    await assignCategory(noteId, categoryId);
    startTransition(() => {
      router.refresh();
    });
  };

  // Sort strictly by date descending, then filter by search query
  const trimmedQuery = searchQuery.trim().toLowerCase();

  const sortedAndFilteredNotes = [...notes]
    .sort((a, b) => {
      const updatedDiff =
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      if (updatedDiff !== 0) return updatedDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })
    .filter((note) => {
      if (!trimmedQuery) return true;
      const matchContent = stripHtml(note.content)
        .toLowerCase()
        .includes(trimmedQuery);
      const matchCategory = note.category?.name
        .toLowerCase()
        .includes(trimmedQuery);
      const matchLabel = (note.labels || []).some((l) =>
        l.name.toLowerCase().includes(trimmedQuery.replace(/^#/, ''))
      );
      return matchContent || matchCategory || matchLabel;
    });

  const isCardCollapsed = (noteId: string) =>
    defaultCollapsed
      ? !collapseOverrides.has(noteId)
      : collapseOverrides.has(noteId);

  const areAllCollapsed =
    sortedAndFilteredNotes.length > 0 &&
    sortedAndFilteredNotes.every((n) => isCardCollapsed(n.id));

  const handleToggleCollapse = (noteId: string) => {
    setCollapseOverrides((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) {
        next.delete(noteId);
      } else {
        next.add(noteId);
      }
      return next;
    });
  };

  const handleToggleAllCollapse = () => {
    setDefaultCollapsed(!areAllCollapsed);
    setCollapseOverrides(new Set());
  };

  const handleSharesChange = (noteId: string, nextShares: NoteShareInfo[]) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === noteId ? { ...n, shares: nextShares } : n))
    );
  };

  const ownedArchivedCount = notes.filter(
    (n) => (n.accessRole ?? 'owner') === 'owner'
  ).length;

  return (
    <div className="space-y-5 pb-12">
      {/* Archive Warning Banner (shown at 45–50 archived items) */}
      {ownedArchivedCount >= ARCHIVE_WARNING_THRESHOLD && (
        <div
          role="alert"
          data-testid="archive-limit-warning"
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-2xl text-xs font-medium border shadow-2xs ${
            ownedArchivedCount >= MAX_ARCHIVED_ITEMS
              ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800/60'
              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/60'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {ownedArchivedCount >= MAX_ARCHIVED_ITEMS
              ? `Archive limit reached (${ownedArchivedCount}/${MAX_ARCHIVED_ITEMS}). Delete older archives for further archiving.`
              : `You can only archive ${MAX_ARCHIVED_ITEMS - ownedArchivedCount} more ${
                  MAX_ARCHIVED_ITEMS - ownedArchivedCount === 1 ? 'item' : 'items'
                } (${ownedArchivedCount}/${MAX_ARCHIVED_ITEMS}). Delete older archives for further archiving.`}
          </span>
        </div>
      )}

      {limitError && (
        <div
          role="alert"
          data-testid="limit-error-banner"
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl text-xs font-medium border bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-200 border-red-200 dark:border-red-800/60"
        >
          <span>{limitError}</span>
          <button
            type="button"
            onClick={() => setLimitError(null)}
            aria-label="Dismiss limit warning"
            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Summary bar */}
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>
          {ownedArchivedCount}/{MAX_ARCHIVED_ITEMS} archived · Sorted newest first
        </span>
        <div className="flex items-center gap-3">
          {sortedAndFilteredNotes.length > 0 && (
            <button
              type="button"
              onClick={handleToggleAllCollapse}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium transition-colors"
            >
              {areAllCollapsed ? (
                <>
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                  <span>Expand all</span>
                </>
              ) : (
                <>
                  <ChevronsDownUp className="w-3.5 h-3.5" />
                  <span>Collapse all</span>
                </>
              )}
            </button>
          )}
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-medium hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Active notes</span>
          </Link>
        </div>
      </div>

      {/* Search archived notes */}
      {notes.length > 0 && (
        <section>
          <SearchBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            resultCount={sortedAndFilteredNotes.length}
            totalCount={notes.length}
          />
        </section>
      )}

      {/* Archived cards list */}
      <section className="space-y-3 pt-1">
        {sortedAndFilteredNotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-14 px-4 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-slate-900/40">
            <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 mb-3">
              <Archive className="w-8 h-8" />
            </div>
            <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">
              {trimmedQuery ? 'No matching archived notes' : 'No completed or archived notes yet'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm mt-1">
              {trimmedQuery
                ? 'Try a different search term or clear the search filter.'
                : 'When you complete or archive a note from your main feed, it moves here for safekeeping.'}
            </p>
            {!trimmedQuery && (
              <Link
                href="/"
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition-colors shadow-xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Go to Active Notes</span>
              </Link>
            )}
          </div>
        ) : (
          sortedAndFilteredNotes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              allCategories={categories}
              allLabels={labels}
              onDelete={handleDelete}
              onPin={handlePin}
              onAssignCategory={handleAssignCategory}
              onUpdateContent={handleUpdateContent}
              onToggleLabel={handleToggleLabel}
              onCreateLabelForNote={handleCreateLabelForNote}
              onToggleComplete={handleToggleComplete}
              onToggleArchive={handleToggleArchive}
              onUpdateDueDate={handleUpdateDueDate}
              onSharesChange={handleSharesChange}
              isArchiveView
              isCollapsed={isCardCollapsed(note.id)}
              onToggleCollapse={handleToggleCollapse}
            />
          ))
        )}
      </section>
    </div>
  );
}
