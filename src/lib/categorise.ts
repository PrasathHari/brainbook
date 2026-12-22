import { db } from '@/db';
import { notes, categories } from '@/db/schema';
import { eq, and } from 'drizzle-orm';
import { classifyNoteWithGemini } from '@/lib/gemini';
import { stripHtml } from '@/lib/rich-text';

export async function processNoteCategorisation(
  noteId: string,
  content: string,
  userId: string
) {
  try {
    // Verify note exists
    const [existingNote] = await db
      .select()
      .from(notes)
      .where(and(eq(notes.id, noteId), eq(notes.userId, userId)))
      .limit(1);

    if (!existingNote) {
      return { error: 'Note not found' };
    }

    // Fetch existing user categories
    const userCategories = await db
      .select()
      .from(categories)
      .where(eq(categories.userId, userId));

    const plainContent = stripHtml(content).trim();

    // Edge case: note is too short (< 3 chars)
    if (plainContent.length < 3) {
      const miscCat = userCategories.find(
        (c) => c.name.toLowerCase() === 'misc'
      );
      await db
        .update(notes)
        .set({
          categoryId: miscCat?.id ?? null,
          aiStatus: 'done',
          updatedAt: new Date(),
        })
        .where(eq(notes.id, noteId));

      return { success: true, category: 'misc' };
    }

    // Classify using Gemini
    const classification = await classifyNoteWithGemini(
      plainContent,
      userCategories.map((c) => ({ name: c.name, emoji: c.emoji }))
    );

    if (classification.isNew) {
      await db
        .update(notes)
        .set({
          suggestedCategory: `${classification.emoji} ${classification.category}`,
          aiStatus: 'done',
          updatedAt: new Date(),
        })
        .where(eq(notes.id, noteId));

      return {
        success: true,
        suggested: classification.category,
        emoji: classification.emoji,
      };
    }

    // Match to existing category (case-insensitive)
    const matchedCategory = userCategories.find(
      (c) => c.name.toLowerCase() === classification.category.toLowerCase()
    );

    if (matchedCategory) {
      await db
        .update(notes)
        .set({
          categoryId: matchedCategory.id,
          aiStatus: 'done',
          suggestedCategory: null,
          updatedAt: new Date(),
        })
        .where(eq(notes.id, noteId));

      return {
        success: true,
        categoryId: matchedCategory.id,
        category: matchedCategory.name,
      };
    }

    // Fallback to misc
    const miscCat = userCategories.find((c) => c.name.toLowerCase() === 'misc');
    await db
      .update(notes)
      .set({
        categoryId: miscCat?.id ?? null,
        aiStatus: 'done',
        updatedAt: new Date(),
      })
      .where(eq(notes.id, noteId));

    return { success: true, category: 'misc' };
  } catch (error) {
    console.error('Categorisation processing failed:', error);
    try {
      const userCategories = await db
        .select()
        .from(categories)
        .where(eq(categories.userId, userId));
      const miscCat = userCategories.find((c) => c.name.toLowerCase() === 'misc');
      await db
        .update(notes)
        .set({
          categoryId: miscCat?.id ?? null,
          aiStatus: 'failed',
          updatedAt: new Date(),
        })
        .where(eq(notes.id, noteId));
    } catch {
      // Ignore fallback error
    }
    return { error: 'Failed' };
  }
}

