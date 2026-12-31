import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { users, categories, notes, DEFAULT_CATEGORIES } from '../src/db/schema';
import { E2E_ENV } from './env';
import { getNoteCard } from './helpers';

async function createIsolatedUserWithNotes(
  browser: Browser,
  label: string,
  activeCount: number,
  archivedCount: number
): Promise<{ context: BrowserContext; userId: string }> {
  const admin = createClient(
    E2E_ENV.NEXT_PUBLIC_SUPABASE_URL,
    E2E_ENV.SUPABASE_SECRET_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  const email = `limits-${label}-${Date.now()}@brainbook.local`;
  const password = `LimitPass!${Date.now()}`;
  const displayName = `Limits ${label}`;

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: displayName },
  });

  if (createErr || !created.user) {
    throw new Error(`Failed to create user ${label}: ${createErr?.message}`);
  }

  const userId = created.user.id;
  const pgClient = postgres(E2E_ENV.DATABASE_URL, { prepare: false, max: 1 });
  const db = drizzle(pgClient);

  await db
    .insert(users)
    .values({ id: userId, email, displayName })
    .onConflictDoNothing();

  await db
    .insert(categories)
    .values(
      DEFAULT_CATEGORIES.map((cat) => ({
        userId,
        name: cat.name,
        emoji: cat.emoji,
        isDefault: true,
        sortOrder: cat.sortOrder,
      }))
    )
    .onConflictDoNothing();

  const seedRows: Array<typeof notes.$inferInsert> = [];
  for (let i = 0; i < activeCount; i += 1) {
    seedRows.push({
      userId,
      content: `Seeded active item ${i + 1}`,
      sortOrder: i,
      isArchived: false,
      isCompleted: false,
    });
  }
  for (let i = 0; i < archivedCount; i += 1) {
    seedRows.push({
      userId,
      content: `Seeded archived item ${i + 1}`,
      sortOrder: i,
      isArchived: true,
      isCompleted: true,
    });
  }
  if (seedRows.length > 0) {
    await db.insert(notes).values(seedRows);
  }

  await pgClient.end();

  const cookieJar = new Map<
    string,
    {
      name: string;
      value: string;
      domain: string;
      path: string;
      expires: number;
      httpOnly: boolean;
      secure: boolean;
      sameSite: 'Lax' | 'Strict' | 'None';
    }
  >();

  const ssrClient = createServerClient(
    E2E_ENV.NEXT_PUBLIC_SUPABASE_URL,
    E2E_ENV.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return Array.from(cookieJar.values()).map(({ name, value }) => ({
            name,
            value,
          }));
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            if (!value) {
              cookieJar.delete(name);
              continue;
            }
            const maxAge =
              typeof options?.maxAge === 'number' ? options.maxAge : 3600;
            cookieJar.set(name, {
              name,
              value,
              domain: '127.0.0.1',
              path: options?.path || '/',
              expires: Math.floor(Date.now() / 1000) + maxAge,
              httpOnly: Boolean(options?.httpOnly),
              secure: false,
              sameSite: 'Lax',
            });
          }
        },
      },
    }
  );

  const { error: signInErr } = await ssrClient.auth.signInWithPassword({
    email,
    password,
  });
  if (signInErr) {
    throw new Error(`Failed to sign in ${label}: ${signInErr.message}`);
  }

  const context = await browser.newContext({
    storageState: {
      cookies: Array.from(cookieJar.values()),
      origins: [],
    },
  });

  return { context, userId };
}

test.describe('Item Limits (50 Active / 50 Archived & 45 Archive Warning)', () => {
  test('warns at 45 archived items on / and /archive', async ({ browser }) => {
    const user = await createIsolatedUserWithNotes(browser, 'warn45', 1, 45);
    try {
      const page = await user.context.newPage();
      await page.goto('/');

      const warning = page.getByTestId('archive-limit-warning');
      await expect(warning).toBeVisible();
      await expect(warning).toContainText(
        /You can only archive 5 more items \(45\/50\)\. Delete older archives for further archiving\./i
      );

      await page.goto('/archive');
      const archiveWarning = page.getByTestId('archive-limit-warning');
      await expect(archiveWarning).toBeVisible();
      await expect(archiveWarning).toContainText(
        /You can only archive 5 more items \(45\/50\)\. Delete older archives for further archiving\./i
      );
    } finally {
      await user.context.close();
    }
  });

  test('blocks archiving at 50 archived items until an older archive is deleted', async ({
    browser,
  }) => {
    const user = await createIsolatedUserWithNotes(browser, 'arch50', 1, 50);
    try {
      const page = await user.context.newPage();
      await page.goto('/');

      const warning = page.getByTestId('archive-limit-warning');
      await expect(warning).toContainText(/Archive limit reached \(50\/50\)/i);

      // Attempting to archive active item should be blocked
      const activeCard = getNoteCard(page, 'Seeded active item 1');
      await activeCard.getByTitle('Archive note').click({ force: true });
      await expect(page.getByTestId('limit-error-banner')).toContainText(
        /Archive limit reached \(50\/50\)/i
      );
      await expect(activeCard).toBeVisible();

      // Delete one archived note on /archive to free a slot
      await page.goto('/archive');
      const firstArchived = page.locator('div[data-note-id]').first();
      await firstArchived.getByTitle('Delete note').click({ force: true });
      await expect(page.getByTestId('archive-limit-warning')).toContainText(
        /You can only archive 1 more item \(49\/50\)/i
      );

      // Now archiving the active note succeeds
      await page.goto('/');
      const cardNow = getNoteCard(page, 'Seeded active item 1');
      await cardNow.getByTitle('Archive note').click({ force: true });
      await expect(cardNow).toHaveCount(0);
    } finally {
      await user.context.close();
    }
  });

  test('blocks creating a 51st active item and re-enables after deleting one', async ({
    browser,
  }) => {
    const user = await createIsolatedUserWithNotes(browser, 'active50', 50, 0);
    try {
      const page = await user.context.newPage();
      await page.goto('/');

      await expect(page.getByTestId('active-limit-warning')).toContainText(
        /Active item limit reached \(50\/50\)/i
      );
      const disabledInput = page.getByPlaceholder(
        'Maximum of 50 active items reached.'
      );
      await expect(disabledInput).toBeDisabled();

      // Delete one active item to re-enable capture
      const firstCard = page.locator('div[data-note-id]').first();
      await firstCard.getByTitle('Delete note').click({ force: true });
      await expect(page.getByTestId('active-limit-warning')).toHaveCount(0);
      await expect(
        page.getByPlaceholder("What's on your mind? (Hit Enter to save)")
      ).toBeEnabled();
    } finally {
      await user.context.close();
    }
  });
});
