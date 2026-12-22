import { type NoteWithCategory } from '@/actions/notes';
import { type Category, type Label } from '@/db/schema';

const DB_NAME = 'brainbook_offline';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const QUEUE_KEY = 'mutation_queue';
const SNAPSHOT_KEY = 'notes_snapshot';

export type OfflineMutation =
  | {
      id: string;
      type: 'createNote';
      tempId: string;
      content: string;
      sortOrder: number;
      createdAt: string;
    }
  | {
      id: string;
      type: 'updateNote';
      noteId: string;
      content: string;
      createdAt: string;
    }
  | {
      id: string;
      type: 'deleteNote';
      noteId: string;
      createdAt: string;
    }
  | {
      id: string;
      type: 'togglePin';
      noteId: string;
      createdAt: string;
    }
  | {
      id: string;
      type: 'toggleComplete';
      noteId: string;
      createdAt: string;
    }
  | {
      id: string;
      type: 'toggleArchive';
      noteId: string;
      createdAt: string;
    }
  | {
      id: string;
      type: 'updateDueDate';
      noteId: string;
      dueDate: string | null;
      createdAt: string;
    }
  | {
      id: string;
      type: 'assignCategory';
      noteId: string;
      categoryId: string;
      createdAt: string;
    };

export interface OfflineSnapshot {
  notes: NoteWithCategory[];
  categories: Category[];
  labels: Label[];
  updatedAt: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      let result: T | null = null;
      req.onsuccess = () => {
        result = (req.result as T | undefined) ?? null;
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => {
        db.close();
        resolve(result);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('IndexedDB read transaction failed'));
      };
    });
  } catch {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(`brainbook_${key}`);
      if (raw) {
        try {
          return JSON.parse(raw) as T;
        } catch {
          return null;
        }
      }
    }
    return null;
  }
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('IndexedDB write transaction failed'));
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error || new Error('IndexedDB write transaction aborted'));
      };
    });
  } catch {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(`brainbook_${key}`, JSON.stringify(value));
      } catch {
        // Ignore storage quota errors
      }
    }
  }
}

interface VersionedQueue {
  ts: number;
  items: OfflineMutation[];
}

const QUEUE_LOCAL_KEY = `brainbook_${QUEUE_KEY}_v2`;
let queueWriteLock: Promise<void> = Promise.resolve();
let lastQueueTs = 0;
let memoryQueue: VersionedQueue | null = null;

function nextMonotonicTs(prevTs = 0): number {
  lastQueueTs = Math.max(Date.now(), lastQueueTs + 1, prevTs + 1);
  return lastQueueTs;
}

function readLocalQueue(): VersionedQueue | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(QUEUE_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VersionedQueue;
    if (parsed && typeof parsed.ts === 'number' && Array.isArray(parsed.items)) {
      return parsed;
    }
  } catch {
    // Ignore malformed storage
  }
  return null;
}

function writeLocalQueue(entry: VersionedQueue): void {
  memoryQueue = entry;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(QUEUE_LOCAL_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}

function coalesceMutation(
  queue: OfflineMutation[],
  mutation: OfflineMutation
): OfflineMutation[] {
  if (
    mutation.type === 'deleteNote' &&
    mutation.noteId.startsWith('offline-')
  ) {
    return queue.filter((m) => {
      if (m.type === 'createNote') return m.tempId !== mutation.noteId;
      return m.noteId !== mutation.noteId;
    });
  }
  if (
    mutation.type === 'updateNote' &&
    mutation.noteId.startsWith('offline-')
  ) {
    const idx = queue.findIndex(
      (m) => m.type === 'createNote' && m.tempId === mutation.noteId
    );
    if (idx !== -1 && queue[idx].type === 'createNote') {
      const updated = [...queue];
      updated[idx] = { ...queue[idx], content: mutation.content };
      return updated;
    }
  }
  return [...queue, mutation];
}

async function readVersionedQueue(): Promise<VersionedQueue> {
  const localEntry = readLocalQueue();
  const idbRaw = await idbGet<VersionedQueue | OfflineMutation[]>(QUEUE_KEY);

  let idbEntry: VersionedQueue | null = null;
  if (Array.isArray(idbRaw)) {
    idbEntry = { ts: 0, items: idbRaw };
  } else if (idbRaw && typeof idbRaw.ts === 'number' && Array.isArray(idbRaw.items)) {
    idbEntry = idbRaw;
  }

  let picked: VersionedQueue = { ts: 0, items: [] };
  if (localEntry && (!idbEntry || localEntry.ts > idbEntry.ts)) {
    picked = localEntry;
  } else if (idbEntry) {
    picked = idbEntry;
  }

  if (!memoryQueue || picked.ts > memoryQueue.ts) {
    memoryQueue = picked;
  }
  lastQueueTs = Math.max(lastQueueTs, memoryQueue.ts);
  return memoryQueue;
}

export async function getOfflineQueue(): Promise<OfflineMutation[]> {
  const entry = await readVersionedQueue();
  return entry.items;
}

export async function setOfflineQueue(queue: OfflineMutation[]): Promise<void> {
  const entry: VersionedQueue = { ts: nextMonotonicTs(), items: queue };
  writeLocalQueue(entry);
  const run = queueWriteLock.then(() => idbSet(QUEUE_KEY, entry));
  queueWriteLock = run.catch(() => {});
  await run;
}

export async function enqueueOfflineMutation(
  mutation: OfflineMutation
): Promise<OfflineMutation[]> {
  const cachedCurrent = memoryQueue ?? readLocalQueue();
  if (cachedCurrent) {
    const nextItems = coalesceMutation(cachedCurrent.items, mutation);
    const entry: VersionedQueue = {
      ts: nextMonotonicTs(cachedCurrent.ts),
      items: nextItems,
    };
    writeLocalQueue(entry);
    const run = queueWriteLock.then(() => idbSet(QUEUE_KEY, entry));
    queueWriteLock = run.catch(() => {});
    await run;
    return nextItems;
  }

  let resultQueue: OfflineMutation[] = [];
  const run = queueWriteLock.then(async () => {
    const current = await readVersionedQueue();
    resultQueue = coalesceMutation(current.items, mutation);
    const entry: VersionedQueue = {
      ts: nextMonotonicTs(current.ts),
      items: resultQueue,
    };
    writeLocalQueue(entry);
    await idbSet(QUEUE_KEY, entry);
  });
  queueWriteLock = run.catch(() => {});
  await run;
  return resultQueue;
}

export async function saveOfflineSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  await idbSet(SNAPSHOT_KEY, snapshot);
}

export async function getOfflineSnapshot(): Promise<OfflineSnapshot | null> {
  return await idbGet<OfflineSnapshot>(SNAPSHOT_KEY);
}

export async function clearOfflineStore(): Promise<void> {
  memoryQueue = null;
  lastQueueTs = 0;

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(QUEUE_LOCAL_KEY);
      window.localStorage.removeItem(`brainbook_${QUEUE_KEY}`);
      window.localStorage.removeItem(`brainbook_${SNAPSHOT_KEY}`);
    } catch {
      // Ignore storage errors
    }
  }

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(QUEUE_KEY);
      store.delete(SNAPSHOT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('IndexedDB clear failed'));
      };
    });
  } catch {
    // Ignore IndexedDB errors if unavailable
  }
}

/**
 * Deterministically replay un-synced offline mutations onto a base notes list.
 */
export function applyOfflineQueueToNotes(
  baseNotes: NoteWithCategory[],
  queue: OfflineMutation[],
  categories: Category[]
): NoteWithCategory[] {
  if (queue.length === 0) return baseNotes;

  let result = [...baseNotes];

  for (const m of queue) {
    switch (m.type) {
      case 'createNote': {
        const existingIdx = result.findIndex((n) => n.id === m.tempId);
        if (existingIdx !== -1) {
          result[existingIdx] = {
            ...result[existingIdx],
            content: m.content,
            sortOrder: m.sortOrder,
          };
        } else {
          const offlineNote: NoteWithCategory = {
            id: m.tempId,
            userId: '',
            categoryId: null,
            content: m.content,
            isPinned: false,
            sortOrder: m.sortOrder,
            isCompleted: false,
            isArchived: false,
            dueDate: null,
            aiStatus: 'done',
            suggestedCategory: null,
            createdAt: new Date(m.createdAt),
            updatedAt: new Date(m.createdAt),
            category: null,
            labels: [],
          };
          result = [offlineNote, ...result];
        }
        break;
      }
      case 'updateNote': {
        result = result.map((n) =>
          n.id === m.noteId
            ? { ...n, content: m.content, updatedAt: new Date(m.createdAt) }
            : n
        );
        break;
      }
      case 'deleteNote': {
        result = result.filter((n) => n.id !== m.noteId);
        break;
      }
      case 'togglePin': {
        result = result.map((n) =>
          n.id === m.noteId ? { ...n, isPinned: !n.isPinned } : n
        );
        break;
      }
      case 'toggleComplete': {
        result = result.filter((n) => n.id !== m.noteId);
        break;
      }
      case 'toggleArchive': {
        result = result.filter((n) => n.id !== m.noteId);
        break;
      }
      case 'updateDueDate': {
        result = result.map((n) =>
          n.id === m.noteId
            ? { ...n, dueDate: m.dueDate ? new Date(m.dueDate) : null }
            : n
        );
        break;
      }
      case 'assignCategory': {
        const matched = categories.find((c) => c.id === m.categoryId) || null;
        result = result.map((n) =>
          n.id === m.noteId
            ? { ...n, categoryId: m.categoryId, category: matched, suggestedCategory: null }
            : n
        );
        break;
      }
    }
  }

  return result;
}

export function isNetworkOrOfflineError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('load failed') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('offline') ||
      msg.includes('offline_network_unavailable') ||
      msg.includes('econnrefused') ||
      msg.includes('enotfound') ||
      msg.includes('etimedout') ||
      msg.includes('unexpected response')
    );
  }
  return false;
}
