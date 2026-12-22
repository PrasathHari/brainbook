'use server';

import { createClient } from '@/lib/supabase/server';
import { requireServerUser } from '@/lib/supabase/offline-auth';
import { db } from '@/db';
import { categories, notes, type Category } from '@/db/schema';
import { eq, and, asc } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

async function getAuthenticatedUser() {
  const supabase = await createClient();
  return requireServerUser(supabase);
}

/** Get all categories for current user */
export async function getCategories(): Promise<Category[]> {
  const user = await getAuthenticatedUser();

  return await db
    .select()
    .from(categories)
    .where(eq(categories.userId, user.id))
    .orderBy(asc(categories.sortOrder), asc(categories.createdAt));
}

/** Create a custom category */
export async function createCategory(name: string, emoji: string): Promise<Category> {
  const user = await getAuthenticatedUser();
  const cleanName = name.trim().toLowerCase();
  const cleanEmoji = emoji.trim() || '🏷️';

  const [newCat] = await db
    .insert(categories)
    .values({
      userId: user.id,
      name: cleanName,
      emoji: cleanEmoji,
      isDefault: false,
      sortOrder: 50,
    })
    .returning();

  revalidatePath('/');
  return newCat;
}

/** Delete a custom category (notes reassigned to misc) */
export async function deleteCategory(categoryId: string): Promise<void> {
  const user = await getAuthenticatedUser();

  // Find user's misc category
  const [miscCat] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.userId, user.id), eq(categories.name, 'misc')))
    .limit(1);

  // Reassign notes belonging to this category to misc
  await db
    .update(notes)
    .set({
      categoryId: miscCat?.id ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(notes.userId, user.id), eq(notes.categoryId, categoryId)));

  // Delete the category
  await db
    .delete(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.userId, user.id)));

  revalidatePath('/');
}

/** Reorder categories */
export async function reorderCategories(orderedIds: string[]): Promise<void> {
  const user = await getAuthenticatedUser();

  for (let i = 0; i < orderedIds.length; i++) {
    await db
      .update(categories)
      .set({ sortOrder: i + 1 })
      .where(and(eq(categories.id, orderedIds[i]), eq(categories.userId, user.id)));
  }

  revalidatePath('/');
}

