'use client';

import { useState, useEffect, useTransition, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { type NoteWithCategory, type NoteShareInfo } from '@/actions/notes';
import { type Category, type Label } from '@/db/schema';
import { NoteCard } from './NoteCard';
import { CategoryFilter } from './CategoryFilter';
import { LabelFilter } from './LabelFilter';
import { SearchBar } from './SearchBar';
import { InstallPrompt } from './InstallPrompt';
import { SuggestedCategoryBanner } from './SuggestedCategoryBanner';
import { EmptyState } from './EmptyState';
import { CaptureInput } from './CaptureInput';
import { stripHtml } from '@/lib/rich-text';
import {
  type OfflineMutation,
  applyOfflineQueueToNotes,
  enqueueOfflineMutation,
  getOfflineQueue,
  getOfflineSnapshot,
  isNetworkOrOfflineError,
  saveOfflineSnapshot,
  setOfflineQueue,
} from '@/lib/offline-store';
import {
  CheckCircle2,
  RotateCcw,
  X,
  ChevronsDownUp,
  ChevronsUpDown,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import {
  createNote,
  deleteNote,
  togglePin,
  assignCategory,
  acceptSuggestedCategory,
  dismissSuggestedCategory,
  updateNote,
  toggleComplete,
  toggleArchive,
  updateDueDate,
  reorderNotes,
} from '@/actions/notes';
import {
  addLabelToNote,
  removeLabelFromNote,
  createLabel,
} from '@/actions/labels';

interface NotesFeedProps {
  initialNotes: NoteWithCategory[];
  categories: Category[];
  initialLabels: Label[];
  offlineFallback?: boolean;
}

interface ToastState {
  noteId: string;
  message: string;
  actionType: 'complete' | 'archive';
}

interface DragVisualState {
  noteId: string;
  startIndex: number;
  currentIndex: number;
  deltaY: number;
  draggedHeight: number;
}

interface DragSession {
  noteId: string;
  startIndex: number;
  currentIndex: number;
  groupStart: number;
  groupEnd: number;
  startY: number;
  initialScrollY: number;
  draggedHeight: number;
  rects: DOMRect[];
}

export function NotesFeed({
  initialNotes,
  categories,
  initialLabels,
  offlineFallback = false,
}: NotesFeedProps) {
  const [notes, setNotes] = useState<NoteWithCategory[]>(initialNotes);
  const [prevInitialNotes, setPrevInitialNotes] = useState(initialNotes);
  const [availableCategories, setAvailableCategories] = useState<Category[]>(categories);
  const [prevCategories, setPrevCategories] = useState(categories);
  const [labels, setLabels] = useState<Label[]>(initialLabels);
  const [prevInitialLabels, setPrevInitialLabels] = useState(initialLabels);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [activeLabelId, setActiveLabelId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [completingIds, setCompletingIds] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, startTransition] = useTransition();
  const router = useRouter();

  // Collapse state (defaultCollapsed + per-card overrides)
  const [defaultCollapsed, setDefaultCollapsed] = useState(false);
  const [collapseOverrides, setCollapseOverrides] = useState<Set<string>>(new Set());

  // Drag-and-drop priority ordering state
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragSessionRef = useRef<DragSession | null>(null);
  const commitReorderRef = useRef<(fromIdx: number, toIdx: number) => void>(() => {});
  const [dragVisual, setDragVisual] = useState<DragVisualState | null>(null);

  // Offline cache & sync queue state
  const [isOnline, setIsOnline] = useState(!offlineFallback);
  const [prevOfflineFallback, setPrevOfflineFallback] = useState(offlineFallback);
  const [pendingQueue, setPendingQueue] = useState<OfflineMutation[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const syncingRef = useRef(false);
  const flushQueueRef = useRef<() => Promise<void>>(async () => {});

  // 45s polling timeout tracker
  const [pollingTimedOut, setPollingTimedOut] = useState(false);
  const pollingStartRef = useRef<number | null>(null);

  // Sync state if server re-renders (preserving any pending offline mutations)
  if (initialNotes !== prevInitialNotes) {
    setPrevInitialNotes(initialNotes);
    setNotes(
      pendingQueue.length > 0
        ? applyOfflineQueueToNotes(initialNotes, pendingQueue, availableCategories)
        : initialNotes
    );
  }

  if (categories !== prevCategories) {
    setPrevCategories(categories);
    if (categories.length > 0 || !offlineFallback) {
      setAvailableCategories(categories);
    }
  }

  if (initialLabels !== prevInitialLabels) {
    setPrevInitialLabels(initialLabels);
    setLabels(initialLabels);
  }

  if (offlineFallback !== prevOfflineFallback) {
    setPrevOfflineFallback(offlineFallback);
    if (!offlineFallback) {
      setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    } else {
      setIsOnline(false);
    }
  }

  const persistSnapshot = async (nextNotes: NoteWithCategory[]) => {
    await saveOfflineSnapshot({
      notes: nextNotes,
      categories: availableCategories,
      labels,
      updatedAt: new Date().toISOString(),
    });
  };

  const enqueueAndPersist = async (
    mutation: OfflineMutation,
    nextNotes: NoteWithCategory[]
  ) => {
    const updatedQueue = await enqueueOfflineMutation(mutation);
    setPendingQueue(updatedQueue);
    await persistSnapshot(nextNotes);
  };

  const flushOfflineQueue = async () => {
    if (syncingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    // Acquire lock synchronously before any await so concurrent online events cannot double-flush
    syncingRef.current = true;

    const remaining: OfflineMutation[] = [];
    const idMap = new Map<string, string>();

    try {
      const queue = await getOfflineQueue();
      if (queue.length === 0) {
        setPendingQueue([]);
        return;
      }

      setIsSyncing(true);
      remaining.push(...queue);

      while (remaining.length > 0) {
        const item = remaining[0];
        const resolveId = (id: string) => idMap.get(id) ?? id;

        try {
          switch (item.type) {
            case 'createNote': {
              const { noteId } = await createNote(item.content);
              idMap.set(item.tempId, noteId);
              break;
            }
            case 'updateNote': {
              await updateNote(resolveId(item.noteId), item.content);
              break;
            }
            case 'deleteNote': {
              await deleteNote(resolveId(item.noteId));
              break;
            }
            case 'togglePin': {
              await togglePin(resolveId(item.noteId));
              break;
            }
            case 'toggleComplete': {
              await toggleComplete(resolveId(item.noteId));
              break;
            }
            case 'toggleArchive': {
              await toggleArchive(resolveId(item.noteId));
              break;
            }
            case 'updateDueDate': {
              await updateDueDate(resolveId(item.noteId), item.dueDate);
              break;
            }
            case 'assignCategory': {
              await assignCategory(resolveId(item.noteId), item.categoryId);
              break;
            }
          }

          remaining.shift();
          await setOfflineQueue(remaining);
          setPendingQueue([...remaining]);
        } catch (err) {
          if (isNetworkOrOfflineError(err)) {
            setIsOnline(false);
            break;
          }
          // Skip stale non-network errors (e.g., deleted item) so remaining mutations sync
          console.error('Skipping failed offline mutation:', item, err);
          remaining.shift();
          await setOfflineQueue(remaining);
          setPendingQueue([...remaining]);
        }
      }

      if (remaining.length === 0) {
        setIsOnline(true);
        startTransition(() => {
          router.refresh();
        });
      }
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    flushQueueRef.current = flushOfflineQueue;
  });

  useEffect(() => {
    let active = true;

    const initOfflineState = async () => {
      const [queue, snapshot] = await Promise.all([
        getOfflineQueue(),
        getOfflineSnapshot(),
      ]);
      if (!active) return;

      const online =
        (typeof navigator !== 'undefined' ? navigator.onLine : true) &&
        !offlineFallback;
      setIsOnline(online);
      setPendingQueue(queue);

      if ((!online || offlineFallback) && snapshot) {
        const restoredCategories =
          categories.length > 0 ? categories : snapshot.categories;
        if (categories.length === 0 && snapshot.categories.length > 0) {
          setAvailableCategories(snapshot.categories);
        }
        if (initialLabels.length === 0 && snapshot.labels.length > 0) {
          setLabels(snapshot.labels);
        }
        const base =
          snapshot.notes.length >= initialNotes.length
            ? snapshot.notes
            : initialNotes;
        setNotes(
          queue.length > 0
            ? applyOfflineQueueToNotes(base, queue, restoredCategories)
            : base
        );
      } else if (queue.length > 0) {
        setNotes(applyOfflineQueueToNotes(initialNotes, queue, categories));
        if (online) {
          void flushQueueRef.current();
        }
      } else if (online) {
        await saveOfflineSnapshot({
          notes: initialNotes,
          categories,
          labels: initialLabels,
          updatedAt: new Date().toISOString(),
        });
      }
    };

    void initOfflineState();

    const handleOnline = () => {
      setIsOnline(true);
      void flushQueueRef.current();
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showUndoToast = (nextToast: ToastState) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(nextToast);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 5000);
  };

  // If any synced note has aiStatus === 'pending', poll router.refresh() every 2s, but timeout in 45s
  const hasPendingNotes =
    isOnline &&
    notes.some((n) => n.aiStatus === 'pending' && !n.id.startsWith('offline-'));

  if (!hasPendingNotes && pollingTimedOut) {
    setPollingTimedOut(false);
  }

  useEffect(() => {
    if (!hasPendingNotes) {
      pollingStartRef.current = null;
      return;
    }

    if (pollingTimedOut) return;

    if (!pollingStartRef.current) {
      pollingStartRef.current = Date.now();
    }

    // 45s Timeout
    const timeoutTimer = setTimeout(() => {
      setPollingTimedOut(true);
      setNotes((prev) =>
        prev.map((n) =>
          n.aiStatus === 'pending' ? { ...n, aiStatus: 'failed' } : n
        )
      );
    }, 45000);

    const interval = setInterval(() => {
      if (
        pollingStartRef.current &&
        Date.now() - pollingStartRef.current >= 45000
      ) {
        setPollingTimedOut(true);
        clearInterval(interval);
        return;
      }

      startTransition(() => {
        router.refresh();
      });
    }, 2000);

    return () => {
      clearInterval(interval);
      clearTimeout(timeoutTimer);
    };
  }, [hasPendingNotes, pollingTimedOut, router]);

  // Handle capture (online Server Action with seamless IndexedDB offline fallback)
  const handleCapture = async (content: string) => {
    const minOrder = notes.reduce(
      (min, n) => (n.sortOrder < min ? n.sortOrder : min),
      0
    );
    const now = new Date();
    const offlineFirst =
      !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
    const tempId = offlineFirst
      ? `offline-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      : `temp-${Date.now()}`;

    const optimisticNote: NoteWithCategory = {
      id: tempId,
      userId: '',
      categoryId: null,
      content,
      isPinned: false,
      sortOrder: minOrder - 1,
      isCompleted: false,
      isArchived: false,
      dueDate: null,
      aiStatus: offlineFirst ? 'done' : 'pending',
      suggestedCategory: null,
      createdAt: now,
      updatedAt: now,
      category: null,
      labels: [],
    };

    const nextNotes = [optimisticNote, ...notes];
    setNotes(nextNotes);

    if (offlineFirst) {
      setIsOnline(false);
      await enqueueAndPersist(
        {
          id: `mut-${Date.now()}`,
          type: 'createNote',
          tempId,
          content,
          sortOrder: optimisticNote.sortOrder,
          createdAt: now.toISOString(),
        },
        nextNotes
      );
      return;
    }

    try {
      const { noteId } = await createNote(content);
      const syncedNotes = nextNotes.map((n) =>
        n.id === tempId ? { ...n, id: noteId } : n
      );
      setNotes(syncedNotes);
      persistSnapshot(syncedNotes);
      startTransition(() => {
        router.refresh();
      });
    } catch (err) {
      if (isNetworkOrOfflineError(err)) {
        const offlineId = `offline-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const fallbackNotes = nextNotes.map((n) =>
          n.id === tempId ? { ...n, id: offlineId, aiStatus: 'done' } : n
        );
        setIsOnline(false);
        setNotes(fallbackNotes);
        await enqueueAndPersist(
          {
            id: `mut-${Date.now()}`,
            type: 'createNote',
            tempId: offlineId,
            content,
            sortOrder: optimisticNote.sortOrder,
            createdAt: now.toISOString(),
          },
          fallbackNotes
        );
        return;
      }

      setNotes((prev) => prev.filter((n) => n.id !== tempId));
      throw err;
    }
  };

  const runMutationWithOfflineQueue = async (
    noteId: string,
    nextNotes: NoteWithCategory[],
    mutation: OfflineMutation,
    serverAction: () => Promise<void>
  ) => {
    const isOfflineTarget =
      !isOnline ||
      noteId.startsWith('offline-') ||
      (typeof navigator !== 'undefined' && !navigator.onLine);

    if (isOfflineTarget) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
      }
      await enqueueAndPersist(mutation, nextNotes);
      return;
    }

    try {
      await serverAction();
      persistSnapshot(nextNotes);
      startTransition(() => {
        router.refresh();
      });
    } catch (err) {
      if (isNetworkOrOfflineError(err)) {
        setIsOnline(false);
        await enqueueAndPersist(mutation, nextNotes);
        return;
      }
      throw err;
    }
  };

  const handleDelete = async (id: string) => {
    const nextNotes = notes.filter((n) => n.id !== id);
    setNotes(nextNotes);
    await runMutationWithOfflineQueue(
      id,
      nextNotes,
      {
        id: `mut-${Date.now()}`,
        type: 'deleteNote',
        noteId: id,
        createdAt: new Date().toISOString(),
      },
      () => deleteNote(id)
    );
  };

  const handlePin = async (id: string) => {
    const nextNotes = notes.map((n) =>
      n.id === id ? { ...n, isPinned: !n.isPinned } : n
    );
    setNotes(nextNotes);
    await runMutationWithOfflineQueue(
      id,
      nextNotes,
      {
        id: `mut-${Date.now()}`,
        type: 'togglePin',
        noteId: id,
        createdAt: new Date().toISOString(),
      },
      () => togglePin(id)
    );
  };

  // Edit inline
  const handleUpdateContent = async (id: string, content: string) => {
    const plainNext = stripHtml(content).trim();
    const isOfflineTarget =
      !isOnline ||
      id.startsWith('offline-') ||
      (typeof navigator !== 'undefined' && !navigator.onLine);

    const nextNotes = notes.map((n) => {
      if (n.id !== id) return n;
      const textChanged = stripHtml(n.content).trim() !== plainNext;
      return {
        ...n,
        content,
        aiStatus: !isOfflineTarget && textChanged ? 'pending' : n.aiStatus,
      };
    });
    setNotes(nextNotes);

    await runMutationWithOfflineQueue(
      id,
      nextNotes,
      {
        id: `mut-${Date.now()}`,
        type: 'updateNote',
        noteId: id,
        content,
        createdAt: new Date().toISOString(),
      },
      () => updateNote(id, content)
    );
  };

  // Strike / Move to Complete -> archives & hides from main view
  const handleToggleComplete = async (noteId: string) => {
    setCompletingIds((prev) => new Set(prev).add(noteId));
    const nextNotes = notes.filter((n) => n.id !== noteId);

    // Let user briefly see the strikethrough animation before hiding
    setTimeout(() => {
      setNotes(nextNotes);
      setCompletingIds((prev) => {
        const next = new Set(prev);
        next.delete(noteId);
        return next;
      });
      showUndoToast({
        noteId,
        message: 'Completed & moved to Archive',
        actionType: 'complete',
      });
    }, 280);

    await runMutationWithOfflineQueue(
      noteId,
      nextNotes,
      {
        id: `mut-${Date.now()}`,
        type: 'toggleComplete',
        noteId,
        createdAt: new Date().toISOString(),
      },
      () => toggleComplete(noteId)
    );
  };

  // Manual Archive -> hides from main view
  const handleToggleArchive = async (noteId: string) => {
    const nextNotes = notes.filter((n) => n.id !== noteId);
    setNotes(nextNotes);
    showUndoToast({
      noteId,
      message: 'Moved to Archive',
      actionType: 'archive',
    });

    await runMutationWithOfflineQueue(
      noteId,
      nextNotes,
      {
        id: `mut-${Date.now()}`,
        type: 'toggleArchive',
        noteId,
        createdAt: new Date().toISOString(),
      },
      () => toggleArchive(noteId)
    );
  };

  // Undo complete / archive from toast
  const handleUndo = async () => {
    if (!toast) return;
    const currentToast = toast;
    setToast(null);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);

    if (currentToast.actionType === 'complete') {
      await toggleComplete(currentToast.noteId);
    } else {
      await toggleArchive(currentToast.noteId);
    }

    startTransition(() => {
      router.refresh();
    });
  };

  // Due Date update
  const handleUpdateDueDate = async (noteId: string, dueDate: string | null) => {
    const nextNotes = notes.map((n) =>
      n.id === noteId
        ? { ...n, dueDate: dueDate ? new Date(dueDate) : null }
        : n
    );
    setNotes(nextNotes);

    await runMutationWithOfflineQueue(
      noteId,
      nextNotes,
      {
        id: `mut-${Date.now()}`,
        type: 'updateDueDate',
        noteId,
        dueDate,
        createdAt: new Date().toISOString(),
      },
      () => updateDueDate(noteId, dueDate)
    );
  };

  // Labels: toggle label on note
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

  // Quick create label and assign to note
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
    const matchedCategory = availableCategories.find((c) => c.id === categoryId);
    const nextNotes = notes.map((n) =>
      n.id === noteId
        ? { ...n, categoryId, category: matchedCategory || null, suggestedCategory: null }
        : n
    );
    setNotes(nextNotes);
    await runMutationWithOfflineQueue(
      noteId,
      nextNotes,
      {
        id: `mut-${Date.now()}`,
        type: 'assignCategory',
        noteId,
        categoryId,
        createdAt: new Date().toISOString(),
      },
      () => assignCategory(noteId, categoryId)
    );
  };

  const handleAcceptSuggestion = async (noteId: string) => {
    await acceptSuggestedCategory(noteId);
    startTransition(() => {
      router.refresh();
    });
  };

  const handleDismissSuggestion = async (noteId: string) => {
    await dismissSuggestedCategory(noteId);
    startTransition(() => {
      router.refresh();
    });
  };

  const handleSharesChange = (noteId: string, nextShares: NoteShareInfo[]) => {
    const nextNotes = notes.map((n) =>
      n.id === noteId ? { ...n, shares: nextShares } : n
    );
    setNotes(nextNotes);
    void persistSnapshot(nextNotes);
  };

  // Live counts for active notes
  const activeNotes = notes.filter((n) => !n.isArchived);
  const categoryIdByName = new Map(
    availableCategories.map((c) => [c.name.toLowerCase(), c.id])
  );

  const categoryCounts = activeNotes.reduce((acc, note) => {
    const resolvedCategoryId =
      note.categoryId && availableCategories.some((c) => c.id === note.categoryId)
        ? note.categoryId
        : note.category?.name
          ? categoryIdByName.get(note.category.name.toLowerCase())
          : undefined;
    if (resolvedCategoryId) {
      acc[resolvedCategoryId] = (acc[resolvedCategoryId] || 0) + 1;
    }
    return acc;
  }, {} as Record<string, number>);

  const labelCounts = activeNotes.reduce((acc, note) => {
    for (const lbl of note.labels || []) {
      acc[lbl.id] = (acc[lbl.id] || 0) + 1;
    }
    return acc;
  }, {} as Record<string, number>);

  // Filter active notes by search query, category, and label
  const trimmedQuery = searchQuery.trim().toLowerCase();
  const activeCategoryName = activeCategory
    ? availableCategories
        .find((c) => c.id === activeCategory)
        ?.name.toLowerCase()
    : undefined;

  const filteredNotes = activeNotes.filter((note) => {
    if (trimmedQuery) {
      const matchContent = stripHtml(note.content)
        .toLowerCase()
        .includes(trimmedQuery);
      const matchCategory = note.category?.name
        .toLowerCase()
        .includes(trimmedQuery);
      const matchLabel = (note.labels || []).some((l) =>
        l.name.toLowerCase().includes(trimmedQuery.replace(/^#/, ''))
      );
      if (!matchContent && !matchCategory && !matchLabel) {
        return false;
      }
    }

    if (
      activeCategory &&
      note.categoryId !== activeCategory &&
      (!activeCategoryName ||
        note.category?.name.toLowerCase() !== activeCategoryName)
    ) {
      return false;
    }

    if (
      activeLabelId &&
      !(note.labels || []).some((l) => l.id === activeLabelId)
    ) {
      return false;
    }

    return true;
  });

  const notesWithSuggestions = activeNotes.filter((n) =>
    Boolean(n.suggestedCategory)
  );

  // Collapse helpers
  const isCardCollapsed = (noteId: string) =>
    defaultCollapsed
      ? !collapseOverrides.has(noteId)
      : collapseOverrides.has(noteId);

  const areAllCollapsed =
    filteredNotes.length > 0 &&
    filteredNotes.every((n) => isCardCollapsed(n.id));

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

  // Reorder filteredNotes[fromIdx -> toIdx] and persist priority order in full list
  const commitFilteredReorder = async (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    if (
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= filteredNotes.length ||
      toIdx >= filteredNotes.length
    ) {
      return;
    }

    const reorderedFiltered = [...filteredNotes];
    const [moved] = reorderedFiltered.splice(fromIdx, 1);
    reorderedFiltered.splice(toIdx, 0, moved);

    const visibleIdSet = new Set(filteredNotes.map((n) => n.id));
    let nextVisiblePtr = 0;

    const reorderedFull = notes.map((n) => {
      if (visibleIdSet.has(n.id)) {
        return reorderedFiltered[nextVisiblePtr++];
      }
      return n;
    });

    const normalized = reorderedFull.map((n, index) => ({
      ...n,
      sortOrder: index,
    }));

    setNotes(normalized);

    const serverIds = normalized
      .filter((n) => !n.id.startsWith('offline-'))
      .map((n) => n.id);

    if (serverIds.length > 0 && isOnline && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        await reorderNotes(serverIds);
        persistSnapshot(normalized);
        startTransition(() => {
          router.refresh();
        });
      } catch (err) {
        if (isNetworkOrOfflineError(err)) {
          setIsOnline(false);
          persistSnapshot(normalized);
          return;
        }
        throw err;
      }
    } else {
      persistSnapshot(normalized);
    }
  };

  useEffect(() => {
    commitReorderRef.current = (fromIdx: number, toIdx: number) => {
      void commitFilteredReorder(fromIdx, toIdx);
    };
  });

  // Keyboard Up/Down reordering on drag handle
  const handleMovePriority = (noteId: string, direction: 'up' | 'down') => {
    const idx = filteredNotes.findIndex((n) => n.id === noteId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= filteredNotes.length) return;
    // Keep pinned notes with pinned notes and unpinned with unpinned
    if (filteredNotes[idx].isPinned !== filteredNotes[targetIdx].isPinned) return;
    void commitFilteredReorder(idx, targetIdx);
  };

  // Pointer drag start on GripVertical handle
  const handleDragStart = (e: React.PointerEvent, noteId: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const startIndex = filteredNotes.findIndex((n) => n.id === noteId);
    if (startIndex === -1 || filteredNotes.length < 2) return;

    const rects = filteredNotes.map((n) => {
      const el = cardRefs.current[n.id];
      return el ? el.getBoundingClientRect() : new DOMRect(0, 0, 0, 64);
    });

    const targetPinned = filteredNotes[startIndex].isPinned;
    let groupStart = startIndex;
    while (groupStart > 0 && filteredNotes[groupStart - 1].isPinned === targetPinned) {
      groupStart--;
    }
    let groupEnd = startIndex;
    while (
      groupEnd < filteredNotes.length - 1 &&
      filteredNotes[groupEnd + 1].isPinned === targetPinned
    ) {
      groupEnd++;
    }

    if (groupStart === groupEnd) return;

    e.preventDefault();

    const draggedHeight = rects[startIndex].height + 12; // 12px = space-y-3 gap

    dragSessionRef.current = {
      noteId,
      startIndex,
      currentIndex: startIndex,
      groupStart,
      groupEnd,
      startY: e.clientY,
      initialScrollY: window.scrollY,
      draggedHeight,
      rects,
    };

    setDragVisual({
      noteId,
      startIndex,
      currentIndex: startIndex,
      deltaY: 0,
      draggedHeight,
    });
  };

  const isDraggingAny = dragVisual !== null;

  useEffect(() => {
    if (!isDraggingAny) return;

    const handlePointerMove = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const scrollDelta = window.scrollY - session.initialScrollY;
      const deltaY = e.clientY - session.startY + scrollDelta;
      const startRect = session.rects[session.startIndex];
      const dragCenterY = startRect.top + startRect.height / 2 + deltaY;

      let targetIndex = session.startIndex;
      if (deltaY > 0) {
        for (let i = session.startIndex + 1; i <= session.groupEnd; i++) {
          const mid = session.rects[i].top + session.rects[i].height / 2;
          if (dragCenterY > mid) {
            targetIndex = i;
          }
        }
      } else if (deltaY < 0) {
        for (let i = session.startIndex - 1; i >= session.groupStart; i--) {
          const mid = session.rects[i].top + session.rects[i].height / 2;
          if (dragCenterY < mid) {
            targetIndex = i;
          }
        }
      }

      session.currentIndex = targetIndex;

      setDragVisual({
        noteId: session.noteId,
        startIndex: session.startIndex,
        currentIndex: targetIndex,
        deltaY,
        draggedHeight: session.draggedHeight,
      });
    };

    const handlePointerUp = () => {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      setDragVisual(null);

      if (session && session.currentIndex !== session.startIndex) {
        commitReorderRef.current(session.startIndex, session.currentIndex);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDraggingAny]);

  return (
    <div className="space-y-5 pb-16">
      {/* PWA Install Banner */}
      <InstallPrompt />

      {/* Offline / Syncing Status Banner */}
      {(!isOnline || isSyncing || pendingQueue.length > 0) && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-medium border shadow-2xs ${
            !isOnline
              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/60'
              : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-200 border-blue-200 dark:border-blue-800/60'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {!isOnline ? (
              <WifiOff className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            ) : (
              <RefreshCw className="w-4 h-4 shrink-0 animate-spin text-blue-600 dark:text-blue-400" />
            )}
            <span className="truncate">
              {!isOnline
                ? "You're offline — changes are saved locally and will sync automatically."
                : isSyncing
                ? `Back online — syncing ${pendingQueue.length} ${
                    pendingQueue.length === 1 ? 'change' : 'changes'
                  }...`
                : `${pendingQueue.length} offline ${
                    pendingQueue.length === 1 ? 'change' : 'changes'
                  } pending sync`}
            </span>
          </div>

          {pendingQueue.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-black/10 dark:bg-white/10">
                {pendingQueue.length} pending
              </span>
              {isOnline && !isSyncing && (
                <button
                  type="button"
                  onClick={() => void flushOfflineQueue()}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                >
                  Sync now
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 1. Quick Capture Input */}
      <section>
        <CaptureInput onCapture={handleCapture} isOnline={isOnline} />
      </section>

      {/* 2. Search Bar */}
      <section>
        <SearchBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          resultCount={filteredNotes.length}
          totalCount={activeNotes.length}
        />
      </section>

      {/* 3. Category Filter Chips */}
      <section>
        <CategoryFilter
          categories={availableCategories}
          activeCategory={activeCategory}
          onSelectCategory={setActiveCategory}
          categoryCounts={categoryCounts}
        />
      </section>

      {/* 4. Label / Tag Filter Chips */}
      {labels.length > 0 && (
        <section className="pt-0.5">
          <LabelFilter
            labels={labels}
            activeLabelId={activeLabelId}
            onSelectLabel={setActiveLabelId}
            labelCounts={labelCounts}
          />
        </section>
      )}

      {/* 5. AI Suggestions Banner */}
      <section>
        <SuggestedCategoryBanner
          notesWithSuggestions={notesWithSuggestions}
          onAccept={handleAcceptSuggestion}
          onDismiss={handleDismissSuggestion}
        />
      </section>

      {/* 6. Active Notes List */}
      <section className="space-y-3 pt-1">
        {filteredNotes.length > 0 && (
          <div className="flex items-center justify-between text-xs text-slate-400 dark:text-slate-500 px-1">
            <span>
              {filteredNotes.length}{' '}
              {filteredNotes.length === 1 ? 'item' : 'items'}
              {filteredNotes.length > 1 && ' · Drag ⋮⋮ to prioritize'}
            </span>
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
          </div>
        )}

        {filteredNotes.length === 0 ? (
          <EmptyState
            filtered={
              Boolean(activeCategory) ||
              Boolean(activeLabelId) ||
              Boolean(trimmedQuery)
            }
          />
        ) : (
          filteredNotes.map((note, idx) => {
            let transform = 'none';
            let transition = 'transform 150ms cubic-bezier(0.2, 0, 0, 1)';
            let zIndex: number | undefined;

            if (dragVisual) {
              if (idx === dragVisual.startIndex) {
                transform = `translateY(${dragVisual.deltaY}px)`;
                transition = 'none';
                zIndex = 40;
              } else if (
                dragVisual.startIndex < dragVisual.currentIndex &&
                idx > dragVisual.startIndex &&
                idx <= dragVisual.currentIndex
              ) {
                transform = `translateY(-${dragVisual.draggedHeight}px)`;
              } else if (
                dragVisual.startIndex > dragVisual.currentIndex &&
                idx >= dragVisual.currentIndex &&
                idx < dragVisual.startIndex
              ) {
                transform = `translateY(${dragVisual.draggedHeight}px)`;
              }
            }

            return (
              <div
                key={note.id}
                ref={(el) => {
                  cardRefs.current[note.id] = el;
                }}
                style={{
                  transform,
                  transition: dragVisual ? transition : undefined,
                  zIndex,
                  position: zIndex ? 'relative' : undefined,
                }}
              >
                <NoteCard
                  note={note}
                  allCategories={availableCategories}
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
                  isCompleting={completingIds.has(note.id)}
                  isCollapsed={isCardCollapsed(note.id)}
                  onToggleCollapse={handleToggleCollapse}
                  isDraggable={filteredNotes.length > 1}
                  isDragging={dragVisual?.noteId === note.id}
                  isOnline={isOnline}
                  hasPendingSync={pendingQueue.some((m) =>
                    m.type === 'createNote' ? m.tempId === note.id : m.noteId === note.id
                  )}
                  onSharesChange={handleSharesChange}
                  onDragHandlePointerDown={handleDragStart}
                  onMovePriority={handleMovePriority}
                />
              </div>
            );
          })
        )}
      </section>

      {/* Undo Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md">
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white shadow-xl border border-slate-700/80 text-xs sm:text-sm">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{toast.message}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                href="/archive"
                className="text-indigo-300 hover:text-indigo-200 font-medium underline underline-offset-2"
              >
                View
              </Link>
              <button
                onClick={handleUndo}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 font-semibold transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Undo</span>
              </button>
              <button
                onClick={() => setToast(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white transition-colors"
                aria-label="Close notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
