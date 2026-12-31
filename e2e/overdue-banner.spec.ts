import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import {
  users,
  categories,
  notes,
  noteShares,
  DEFAULT_CATEGORIES,
} from '../src/db/schema';
import { E2E_ENV } from './env';
import { getNoteCard } from './helpers';

async function createUserContext(browser: Browser, label: string): Promise<{
  context: BrowserContext;
  userId: string;
  email: string;
}> {
  const admin = createClient(
    E2E_ENV.NEXT_PUBLIC_SUPABASE_URL,
    E2E_ENV.SUPABASE_SECRET_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  const email = `overdue-${label}-${Date.now()}@brainbook.local`;
  const password = `OverduePass!${Date.now()}`;
  const displayName = `Overdue ${label}`;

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

  return { context, userId, email };
}

function localNoonOffset(daysFromToday: number): Date {
  const now = new Date();
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysFromToday,
    12,
    0,
    0
  );
}

test.describe('Due / Overdue Collapsed Container', () => {
  test('groups due-today and overdue items (including shared) into a collapsed container at the top', async ({
    browser,
  }) => {
    const owner = await createUserContext(browser, 'owner');
    const collaborator = await createUserContext(browser, 'collab');

    const pgClient = postgres(E2E_ENV.DATABASE_URL, { prepare: false, max: 1 });
    const db = drizzle(pgClient);

    try {
      const [overdueNote] = await db
        .insert(notes)
        .values({
          userId: owner.userId,
          content: 'Yesterday overdue task',
          dueDate: localNoonOffset(-1),
          sortOrder: 0,
        })
        .returning();

      await db.insert(notes).values([
        {
          userId: owner.userId,
          content: 'Today due task',
          dueDate: localNoonOffset(0),
          sortOrder: 1,
        },
        {
          userId: owner.userId,
          content: 'Tomorrow future task',
          dueDate: localNoonOffset(1),
          sortOrder: 2,
        },
        {
          userId: owner.userId,
          content: 'Regular note without due date',
          dueDate: null,
          sortOrder: 3,
        },
      ]);

      await db.insert(noteShares).values({
        noteId: overdueNote.id,
        userId: collaborator.userId,
        sharedByUserId: owner.userId,
        accessLevel: 'edit',
      });

      const page = await owner.context.newPage();
      await page.goto('/');

      // Container is collapsed by default with exact counts
      const container = page.getByTestId('overdue-container');
      const banner = page.getByTestId('overdue-banner');
      await expect(container).toBeVisible();
      await expect(banner).toHaveAttribute('aria-expanded', 'false');
      await expect(banner).toContainText('2 items due or overdue');
      await expect(banner).toContainText('1 overdue · 1 due today');

      // Breaching items are hidden inside collapsed container; regular items stay visible
      await expect(getNoteCard(page, 'Yesterday overdue task')).toHaveCount(0);
      await expect(getNoteCard(page, 'Today due task')).toHaveCount(0);
      await expect(getNoteCard(page, 'Tomorrow future task')).toBeVisible();
      await expect(getNoteCard(page, 'Regular note without due date')).toBeVisible();

      // Expanding reveals each breaching item exactly once (not duplicated below)
      await banner.click();
      await expect(banner).toHaveAttribute('aria-expanded', 'true');
      await expect(getNoteCard(page, 'Yesterday overdue task')).toHaveCount(1);
      await expect(getNoteCard(page, 'Today due task')).toHaveCount(1);

      // Rescheduling the due-today item to Tomorrow removes it from the container
      const todayCard = getNoteCard(page, 'Today due task');
      await todayCard.getByTitle('Set due date').click();
      await todayCard.getByRole('button', { name: 'Tomorrow' }).click();
      await expect(banner).toContainText('1 item due or overdue');
      await expect(banner).toContainText('1 overdue');

      // Shared collaborator also sees the shared overdue item in their own collapsed container
      const collabPage = await collaborator.context.newPage();
      await collabPage.goto('/');
      const collabBanner = collabPage.getByTestId('overdue-banner');
      await expect(collabBanner).toBeVisible();
      await expect(collabBanner).toHaveAttribute('aria-expanded', 'false');
      await expect(collabBanner).toContainText('1 item due or overdue');
      await collabBanner.click();
      await expect(getNoteCard(collabPage, 'Yesterday overdue task')).toBeVisible();
    } finally {
      await pgClient.end();
      await owner.context.close();
      await collaborator.context.close();
    }
  });
});
