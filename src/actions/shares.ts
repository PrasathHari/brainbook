'use server';

import { createClient } from '@/lib/supabase/server';
import { requireServerUser } from '@/lib/supabase/offline-auth';
import { db } from '@/db';
import {
  notes,
  noteShares,
  users,
  type ShareAccessLevel,
} from '@/db/schema';
import { and, asc, eq, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import type { NoteShareInfo } from './notes';

export type ShareMutationResult =
  | { ok: true; shares: NoteShareInfo[] }
  | { ok: false; error: string };

async function listSharesForNote(noteId: string): Promise<NoteShareInfo[]> {
  const rows = await db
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
    .where(eq(noteShares.noteId, noteId))
    .orderBy(asc(noteShares.createdAt));

  return rows.map((row) => ({
    ...row,
    accessLevel: row.accessLevel === 'edit' ? 'edit' : 'read',
  }));
}

async function verifyNoteOwner(
  noteId: string,
  callerId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [note] = await db
    .select({ id: notes.id, userId: notes.userId })
    .from(notes)
    .where(eq(notes.id, noteId))
    .limit(1);

  if (!note) {
    return { ok: false, error: 'Note not found' };
  }

  if (note.userId !== callerId) {
    return { ok: false, error: 'Only the owner can share or manage access for this item' };
  }

  return { ok: true };
}

/** Share a note with another user by email (owner only). Upserts read/edit level. */
export async function shareNote(
  noteId: string,
  recipientEmail: string,
  accessLevel: ShareAccessLevel
): Promise<ShareMutationResult> {
  const supabase = await createClient();
  const user = await requireServerUser(supabase);

  if (accessLevel !== 'read' && accessLevel !== 'edit') {
    return { ok: false, error: 'Invalid access level' };
  }

  const ownership = await verifyNoteOwner(noteId, user.id);
  if (!ownership.ok) {
    return ownership;
  }

  const cleanEmail = recipientEmail.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Please enter a valid email address' };
  }

  const [recipient] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(sql`lower(${users.email}) = ${cleanEmail}`)
    .limit(1);

  if (!recipient) {
    return {
      ok: false,
      error: 'No BrainBook user found with that email. Ask them to sign in once first.',
    };
  }

  if (recipient.id === user.id) {
    return { ok: false, error: 'You are already the owner of this item' };
  }

  await db
    .insert(noteShares)
    .values({
      noteId,
      userId: recipient.id,
      sharedByUserId: user.id,
      accessLevel,
    })
    .onConflictDoUpdate({
      target: [noteShares.noteId, noteShares.userId],
      set: {
        accessLevel,
        updatedAt: new Date(),
      },
    });

  revalidatePath('/');
  revalidatePath('/archive');
  return { ok: true, shares: await listSharesForNote(noteId) };
}

/** Change a collaborator's access level between read and edit (owner only). */
export async function updateNoteShareAccess(
  noteId: string,
  targetUserId: string,
  accessLevel: ShareAccessLevel
): Promise<ShareMutationResult> {
  const supabase = await createClient();
  const user = await requireServerUser(supabase);

  if (accessLevel !== 'read' && accessLevel !== 'edit') {
    return { ok: false, error: 'Invalid access level' };
  }

  const ownership = await verifyNoteOwner(noteId, user.id);
  if (!ownership.ok) {
    return ownership;
  }

  await db
    .update(noteShares)
    .set({
      accessLevel,
      updatedAt: new Date(),
    })
    .where(and(eq(noteShares.noteId, noteId), eq(noteShares.userId, targetUserId)));

  revalidatePath('/');
  revalidatePath('/archive');
  return { ok: true, shares: await listSharesForNote(noteId) };
}

/** Revoke a user's access to a shared note (owner only). */
export async function removeNoteShare(
  noteId: string,
  targetUserId: string
): Promise<ShareMutationResult> {
  const supabase = await createClient();
  const user = await requireServerUser(supabase);

  const ownership = await verifyNoteOwner(noteId, user.id);
  if (!ownership.ok) {
    return ownership;
  }

  await db
    .delete(noteShares)
    .where(and(eq(noteShares.noteId, noteId), eq(noteShares.userId, targetUserId)));

  revalidatePath('/');
  revalidatePath('/archive');
  return { ok: true, shares: await listSharesForNote(noteId) };
}
