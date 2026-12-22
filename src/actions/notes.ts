'use server';

import { createClient } from '@/lib/supabase/server';
import { requireServerUser } from '@/lib/supabase/offline-auth';
import { db } from '@/db';
import {
  notes,
  categories,
  labels,
  noteLabels,
  noteShares,
  users,
  type Note,
  type Category,
  type Label,
  type ShareAccessLevel,
} from '@/db/schema';
import { eq, and, asc, desc, inArray, or, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { processNoteCategorisation } from '@/lib/categorise';
import { isHtmlContent, sanitizeRichHtml, stripHtml } from '@/lib/rich-text';

async function getAuthenticatedUser() {
  const supabase = await createClient();
  return requireServerUser(supabase);
}

export type NoteAccessRole = 'owner' | 'read' | 'edit';

export interface NoteOwnerInfo {
  id: string;
  email: string;
  displayName: string | null;
}

export interface NoteShareInfo {
  id: string;
  noteId: string;
  userId: string;
  email: string;
  displayName: string | null;
  accessLevel: ShareAccessLevel;
  createdAt: Date;
}

export type NoteWithCategory = Note & {
  category?: Category | null;
  labels: Label[];
  accessRole?: NoteAccessRole;
  owner?: NoteOwnerInfo | null;
  shares?: NoteShareInfo[];
};

async function getUserSharedAccessMap(
  userId: string
): Promise<Map<string, ShareAccessLevel>> {
  const rows = await db
    .select({
      noteId: noteShares.noteId,
      accessLevel: noteShares.accessLevel,
    })
    .from(noteShares)
    .where(eq(noteShares.userId, userId));

  const map = new Map<string, ShareAccessLevel>();
  for (const row of rows) {
    map.set(row.noteId, row.accessLevel === 'edit' ? 'edit' : 'read');
  }
  return map;
}

async function resolveNoteAccess(
  noteId: string,
  userId: string
): Promise<{ note: Note | null; role: NoteAccessRole | null }> {
  const [note] = await db
    .select()
    .from(notes)
    .where(eq(notes.id, noteId))
    .limit(1);

  if (!note) {
    return { note: null, role: null };
  }

  if (note.userId === userId) {
    return { note, role: 'owner' };
  }

  const [share] = await db
    .select({ accessLevel: noteShares.accessLevel })
    .from(noteShares)
    .where(and(eq(noteShares.noteId, noteId), eq(noteShares.userId, userId)))
    .limit(1);

  if (!share) {
    return { note: null, role: null };
  }

  return {
    note,
    role: share.accessLevel === 'edit' ? 'edit' : 'read',
  };
}

/** Fetch active (non-archived) notes owned by or shared with the current user */
export async function getNotes(): Promise<NoteWithCategory[]> {
  const user = await getAuthenticatedUser();
  const sharedMap = await getUserSharedAccessMap(user.id);
  const sharedIds = Array.from(sharedMap.keys());

  const accessFilter =
    sharedIds.length > 0
      ? or(eq(notes.userId, user.id), inArray(notes.id, sharedIds))
      : eq(notes.userId, user.id);

  const userNotes = await db
    .select({
      note: notes,
      category: categories,
    })
    .from(notes)
    .leftJoin(categories, eq(notes.categoryId, categories.id))
    .where(and(accessFilter, eq(notes.isArchived, false)))
    .orderBy(desc(notes.isPinned), asc(notes.sortOrder), desc(notes.createdAt));

  return attachLabelsToNotes(userNotes, user.id, sharedMap);
}

/** Fetch archived/completed notes sorted strictly by date descending */
export async function getArchivedNotes(): Promise<NoteWithCategory[]> {
  const user = await getAuthenticatedUser();
  const sharedMap = await getUserSharedAccessMap(user.id);
  const sharedIds = Array.from(sharedMap.keys());

  const accessFilter =
    sharedIds.length > 0
      ? or(eq(notes.userId, user.id), inArray(notes.id, sharedIds))
      : eq(notes.userId, user.id);

  const userNotes = await db
    .select({
      note: notes,
      category: categories,
    })
    .from(notes)
    .leftJoin(categories, eq(notes.categoryId, categories.id))
    .where(and(accessFilter, eq(notes.isArchived, true)))
    .orderBy(desc(notes.updatedAt), desc(notes.createdAt));

  return attachLabelsToNotes(userNotes, user.id, sharedMap);
}

/** Count archived notes accessible by the current user */
export async function getArchivedCount(): Promise<number> {
  const user = await getAuthenticatedUser();
  const sharedMap = await getUserSharedAccessMap(user.id);
  const sharedIds = Array.from(sharedMap.keys());

  const accessFilter =
    sharedIds.length > 0
      ? or(eq(notes.userId, user.id), inArray(notes.id, sharedIds))
      : eq(notes.userId, user.id);

  const archived = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(accessFilter, eq(notes.isArchived, true)));

  return archived.length;
}

async function attachLabelsToNotes(
  userNotes: { note: Note; category: Category | null }[],
  currentUserId: string,
  sharedMap: Map<string, ShareAccessLevel>
): Promise<NoteWithCategory[]> {
  if (userNotes.length === 0) {
    return [];
  }

  const noteIds = userNotes.map((n) => n.note.id);
  const ownedNoteIds = userNotes
    .filter((n) => n.note.userId === currentUserId)
    .map((n) => n.note.id);
  const sharedOwnerIds = Array.from(
    new Set(
      userNotes
        .filter((n) => n.note.userId !== currentUserId)
        .map((n) => n.note.userId)
    )
  );

  const [labelsRows, shareRows, ownerRows] = await Promise.all([
    db
      .select({
        noteId: noteLabels.noteId,
        label: labels,
      })
      .from(noteLabels)
      .innerJoin(labels, eq(noteLabels.labelId, labels.id))
      .where(inArray(noteLabels.noteId, noteIds)),
    ownedNoteIds.length > 0
      ? db
          .select({
            id: noteShares.id,
            noteId: noteShares.noteId,
            userId: users.id,
            email: users.email,
            displayName: users.displayName,
            accessLevel: noteShares.accessLevel,
            createdAt: noteShares.createdAt,
          })
          .from(noteShares)
          .innerJoin(users, eq(noteShares.userId, users.id))
          .where(inArray(noteShares.noteId, ownedNoteIds))
          .orderBy(asc(noteShares.createdAt))
      : Promise.resolve([]),
    sharedOwnerIds.length > 0
      ? db
          .select({
            id: users.id,
            email: users.email,
            displayName: users.displayName,
          })
          .from(users)
          .where(inArray(users.id, sharedOwnerIds))
      : Promise.resolve([]),
  ]);

  const labelsByNoteId: Record<string, Label[]> = {};
  for (const row of labelsRows) {
    if (!labelsByNoteId[row.noteId]) {
      labelsByNoteId[row.noteId] = [];
    }
    labelsByNoteId[row.noteId].push(row.label);
  }

  const sharesByNoteId: Record<string, NoteShareInfo[]> = {};
  for (const row of shareRows) {
    if (!sharesByNoteId[row.noteId]) {
      sharesByNoteId[row.noteId] = [];
    }
    sharesByNoteId[row.noteId].push({
      ...row,
      accessLevel: row.accessLevel === 'edit' ? 'edit' : 'read',
    });
  }

  const ownersById = new Map<string, NoteOwnerInfo>();
  for (const row of ownerRows) {
    ownersById.set(row.id, row);
  }

  return userNotes.map(({ note, category }) => {
    const isOwner = note.userId === currentUserId;
    const accessRole: NoteAccessRole = isOwner
      ? 'owner'
      : sharedMap.get(note.id) || 'read';

    return {
      ...note,
      category,
      labels: labelsByNoteId[note.id] || [],
      accessRole,
      owner: isOwner ? null : ownersById.get(note.userId) ?? null,
      shares: isOwner ? sharesByNoteId[note.id] || [] : [],
    };
  });
}

/** Create a new note and trigger async categorisation */
export async function createNote(content: string): Promise<{ noteId: string }> {
  const user = await getAuthenticatedUser();
  const trimmed = content.trim();

  if (!trimmed) {
    throw new Error('Note content cannot be empty');
  }

  // Place newly created note at the top of the priority list
  const [minRow] = await db
    .select({ minOrder: sql<number>`coalesce(min(${notes.sortOrder}), 0)` })
    .from(notes)
    .where(and(eq(notes.userId, user.id), eq(notes.isArchived, false)));

  const nextSortOrder = Number(minRow?.minOrder ?? 0) - 1;

  const [newNote] = await db
    .insert(notes)
    .values({
      userId: user.id,
      content: trimmed,
      sortOrder: nextSortOrder,
      aiStatus: 'pending',
    })
    .returning();

  // Fire-and-forget categorisation after response
  after(async () => {
    await processNoteCategorisation(newNote.id, trimmed, user.id);
  });

  revalidatePath('/');
  return { noteId: newNote.id };
}

/** Delete a note by ID (must belong to current user) */
export async function deleteNote(noteId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  await db
    .delete(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)));

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Edit a note's content. Re-triggers categorisation if plain-text content changed. */
export async function updateNote(noteId: string, content: string): Promise<void> {
  const user = await getAuthenticatedUser();
  const rawTrimmed = content.trim();
  const nextContent = isHtmlContent(rawTrimmed)
    ? sanitizeRichHtml(rawTrimmed)
    : rawTrimmed;

  const plainNext = stripHtml(nextContent).trim();
  if (!plainNext) {
    throw new Error('Note content cannot be empty');
  }

  const { note: existingNote, role } = await resolveNoteAccess(noteId, user.id);

  if (!existingNote || !role) {
    throw new Error('Note not found');
  }

  if (role !== 'owner' && role !== 'edit') {
    throw new Error('Forbidden: edit access required');
  }

  const contentChanged = stripHtml(existingNote.content).trim() !== plainNext;

  await db
    .update(notes)
    .set({
      content: nextContent,
      aiStatus: contentChanged ? 'pending' : existingNote.aiStatus,
      updatedAt: new Date(),
    })
    .where(eq(notes.id, noteId));

  if (contentChanged) {
    after(async () => {
      await processNoteCategorisation(noteId, plainNext, existingNote.userId);
    });
  }

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Toggle pin status */
export async function togglePin(noteId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  const [existing] = await db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .limit(1);

  if (!existing) {
    throw new Error('Note not found');
  }

  await db
    .update(notes)
    .set({
      isPinned: !existing.isPinned,
      updatedAt: new Date(),
    })
    .where(eq(notes.id, noteId));

  revalidatePath('/');
}

/** Manually assign a category (override AI) */
export async function assignCategory(noteId: string, categoryId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  await db
    .update(notes)
    .set({
      categoryId,
      suggestedCategory: null,
      aiStatus: 'done',
      updatedAt: new Date(),
    })
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)));

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Accept AI-suggested new category: creates category + assigns note */
export async function acceptSuggestedCategory(noteId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  const [note] = await db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .limit(1);

  if (!note || !note.suggestedCategory) {
    return;
  }

  const parts = note.suggestedCategory.trim().split(' ');
  let emoji = '🏷️';
  let name = note.suggestedCategory.trim();

  if (parts.length > 1) {
    emoji = parts[0];
    name = parts.slice(1).join(' ');
  }

  const cleanName = name.toLowerCase().trim();

  let targetCategoryId: string;

  const [existingCat] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.userId, user.id), eq(categories.name, cleanName)))
    .limit(1);

  if (existingCat) {
    targetCategoryId = existingCat.id;
  } else {
    const [createdCat] = await db
      .insert(categories)
      .values({
        userId: user.id,
        name: cleanName,
        emoji,
        isDefault: false,
        sortOrder: 50,
      })
      .returning();
    targetCategoryId = createdCat.id;
  }

  await db
    .update(notes)
    .set({
      categoryId: targetCategoryId,
      suggestedCategory: null,
      aiStatus: 'done',
      updatedAt: new Date(),
    })
    .where(eq(notes.id, noteId));

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Dismiss AI-suggested category: fallback to misc */
export async function dismissSuggestedCategory(noteId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  const [miscCat] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.userId, user.id), eq(categories.name, 'misc')))
    .limit(1);

  await db
    .update(notes)
    .set({
      categoryId: miscCat?.id ?? null,
      suggestedCategory: null,
      aiStatus: 'done',
      updatedAt: new Date(),
    })
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)));

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Toggle note completion: completing archives the note; uncompleting restores it */
export async function toggleComplete(noteId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  const [existing] = await db
    .select({ isCompleted: notes.isCompleted })
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .limit(1);

  if (!existing) {
    throw new Error('Note not found');
  }

  const nextCompleted = !existing.isCompleted;

  await db
    .update(notes)
    .set({
      isCompleted: nextCompleted,
      isArchived: nextCompleted,
      updatedAt: new Date(),
    })
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)));

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Toggle archive status (unarchiving also restores completion state to active) */
export async function toggleArchive(noteId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  const [existing] = await db
    .select({ isArchived: notes.isArchived, isCompleted: notes.isCompleted })
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .limit(1);

  if (!existing) {
    throw new Error('Note not found');
  }

  const nextArchived = !existing.isArchived;

  await db
    .update(notes)
    .set({
      isArchived: nextArchived,
      isCompleted: nextArchived ? existing.isCompleted : false,
      updatedAt: new Date(),
    })
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)));

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Set or clear due date (allowed for owner and edit collaborators) */
export async function updateDueDate(
  noteId: string,
  dueDate: string | null
): Promise<void> {
  const user = await getAuthenticatedUser();
  const { note: existingNote, role } = await resolveNoteAccess(noteId, user.id);

  if (!existingNote || !role) {
    throw new Error('Note not found');
  }

  if (role !== 'owner' && role !== 'edit') {
    throw new Error('Forbidden: edit access required');
  }

  await db
    .update(notes)
    .set({
      dueDate: dueDate ? new Date(dueDate) : null,
      updatedAt: new Date(),
    })
    .where(eq(notes.id, noteId));

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Persist priority order of notes */
export async function reorderNotes(orderedIds: string[]): Promise<void> {
  const user = await getAuthenticatedUser();

  if (orderedIds.length === 0) {
    return;
  }

  const cases = orderedIds.map(
    (id, index) => sql`WHEN ${notes.id} = ${id} THEN ${sql.raw(String(index))}`
  );

  await db
    .update(notes)
    .set({
      sortOrder: sql`CASE ${sql.join(cases, sql` `)} ELSE ${notes.sortOrder} END`,
    })
    .where(and(eq(notes.userId, user.id), inArray(notes.id, orderedIds)));

  revalidatePath('/');
}

