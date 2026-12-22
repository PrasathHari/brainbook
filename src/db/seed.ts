import { db } from './index';
import { categories, DEFAULT_CATEGORIES } from './schema';
import { eq } from 'drizzle-orm';

export async function seedUserDefaultCategories(userId: string) {
  // Check if categories already exist for user
  const existing = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.userId, userId))
    .limit(1);

  if (existing.length > 0) {
    return;
  }

  const categoryRows = DEFAULT_CATEGORIES.map((cat) => ({
    userId,
    name: cat.name,
    emoji: cat.emoji,
    isDefault: true,
    sortOrder: cat.sortOrder,
  }));

  await db.insert(categories).values(categoryRows).onConflictDoNothing();
}

