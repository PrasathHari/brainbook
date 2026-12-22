'use server';

import { createClient } from '@/lib/supabase/server';
import { requireServerUser } from '@/lib/supabase/offline-auth';
import { db } from '@/db';
import { labels, noteLabels, notes, type Label, LABEL_COLORS } from '@/db/schema';
import { eq, and, asc } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

async function getAuthenticatedUser() {
  const supabase = await createClient();
  return requireServerUser(supabase);
}

/** Get all labels for current user */
export async function getLabels(): Promise<Label[]> {
  const user = await getAuthenticatedUser();

  return await db
    .select()
    .from(labels)
    .where(eq(labels.userId, user.id))
    .orderBy(asc(labels.name));
}

/** Create a label */
export async function createLabel(name: string, color?: string): Promise<Label> {
  const user = await getAuthenticatedUser();
  const cleanName = name.trim().toLowerCase().replace(/\s+/g, '-');
  if (!cleanName) {
    throw new Error('Label name cannot be empty');
  }

  // Random color from palette if not provided
  const chosenColor =
    color || LABEL_COLORS[Math.floor(Math.random() * LABEL_COLORS.length)];

  // Check if exists
  const [existing] = await db
    .select()
    .from(labels)
    .where(and(eq(labels.userId, user.id), eq(labels.name, cleanName)))
    .limit(1);

  if (existing) {
    return existing;
  }

  const [newLabel] = await db
    .insert(labels)
    .values({
      userId: user.id,
      name: cleanName,
      color: chosenColor,
    })
    .returning();

  revalidatePath('/');
  revalidatePath('/archive');
  return newLabel;
}

/** Delete a label (cascades and removes from all notes) */
export async function deleteLabel(labelId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  await db
    .delete(labels)
    .where(and(eq(labels.id, labelId), eq(labels.userId, user.id)));

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Add a label to a note */
export async function addLabelToNote(noteId: string, labelId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  // Verify ownership of both note and label
  const [userNote] = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .limit(1);

  const [userLabel] = await db
    .select({ id: labels.id })
    .from(labels)
    .where(and(eq(labels.id, labelId), eq(labels.userId, user.id)))
    .limit(1);

  if (!userNote || !userLabel) {
    throw new Error('Note or Label not found');
  }

  await db
    .insert(noteLabels)
    .values({ noteId, labelId })
    .onConflictDoNothing();

  revalidatePath('/');
  revalidatePath('/archive');
}

/** Remove a label from a note */
export async function removeLabelFromNote(noteId: string, labelId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  // Verify ownership
  const [userNote] = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.userId, user.id)))
    .limit(1);

  if (!userNote) {
    throw new Error('Note not found');
  }

  await db
    .delete(noteLabels)
    .where(and(eq(noteLabels.noteId, noteId), eq(noteLabels.labelId, labelId)));

  revalidatePath('/');
  revalidatePath('/archive');
}

