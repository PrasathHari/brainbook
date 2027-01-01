import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { users, categories, DEFAULT_CATEGORIES } from '../src/db/schema';
import { E2E_ENV } from './env';
import { captureNote, deleteNoteIfPresent, getNoteCard } from './helpers';

async function createAuthenticatedUserContext(
  browser: Browser,
  label: string
): Promise<{ context: BrowserContext; email: string; userId: string }> {
  const admin = createClient(
    E2E_ENV.NEXT_PUBLIC_SUPABASE_URL,
    E2E_ENV.SUPABASE_SECRET_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  const email = `share-${label}-${Date.now()}@brainbook.local`;
  const password = `SharePass!${Date.now()}`;
  const displayName = `Share ${label.toUpperCase()}`;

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

  return { context, email, userId };
}

test.describe('Multi-User Note Sharing & Access Control', () => {
  test('owner shares item with multiple users (read & edit), non-owners cannot share, and collaborator edits sync back', async ({
    browser,
    page,
  }) => {
    const uid = Date.now();
    const originalText = `Shared roadmap task ${uid}`;
    const updatedText = `Shared roadmap task edited by collaborator ${uid}`;

    const userB = await createAuthenticatedUserContext(browser, 'reader-editor');
    const userC = await createAuthenticatedUserContext(browser, 'viewer');

    try {
      await page.goto('/');
      const ownerCard = await captureNote(page, originalText);

      // Open Share modal as Owner
      await ownerCard.getByRole('button', { name: 'Share note' }).click({ force: true });
      const modal = page.getByTestId('share-modal');
      await expect(modal).toBeVisible();

      // Unknown email displays clear validation error
      await modal.getByLabel('Collaborator email').fill('nobody@brainbook.local');
      await modal.getByRole('button', { name: 'Share', exact: true }).click();
      await expect(modal.getByRole('alert')).toContainText(/No BrainBook user found/i);

      // Share with User B as Read only and User C as Read only
      await modal.getByLabel('Collaborator email').fill(userB.email);
      await modal.getByLabel('Access level', { exact: true }).selectOption('read');
      await modal.getByRole('button', { name: 'Share', exact: true }).click();
      await expect(modal.getByTestId(`share-row-${userB.email}`)).toBeVisible();

      await modal.getByLabel('Collaborator email').fill(userC.email);
      await modal.getByLabel('Access level', { exact: true }).selectOption('read');
      await modal.getByRole('button', { name: 'Share', exact: true }).click();
      await expect(modal.getByTestId(`share-row-${userC.email}`)).toBeVisible();

      await modal.getByRole('button', { name: 'Close share dialog' }).click();
      await expect(ownerCard.getByTestId('owner-shared-badge')).toContainText(
        'Shared (2)'
      );

      // User B sees the item as View only and cannot edit, share, or delete
      const pageB = await userB.context.newPage();
      await pageB.goto('/');
      const cardB = getNoteCard(pageB, originalText);
      await expect(cardB).toBeVisible();
      await expect(cardB.getByTestId('shared-access-badge')).toContainText('View only');
      await expect(cardB.getByTitle('Edit note')).toHaveCount(0);
      await expect(cardB.getByRole('button', { name: 'Share note' })).toHaveCount(0);
      await expect(cardB.getByTitle('Delete note')).toHaveCount(0);

      // Clicking body in read-only mode does not open WYSIWYG editor
      await cardB.getByText(originalText).click();
      await expect(pageB.locator('[data-testid="wysiwyg-editor"]')).toHaveCount(0);

      // User C also sees the shared item in Read only mode
      const pageC = await userC.context.newPage();
      await pageC.goto('/');
      const cardC = getNoteCard(pageC, originalText);
      await expect(cardC).toBeVisible();
      await expect(cardC.getByTestId('shared-access-badge')).toContainText('View only');

      // Owner upgrades User B to Can edit
      await ownerCard.getByTestId('owner-shared-badge').click();
      const reopenedModal = page.getByTestId('share-modal');
      await reopenedModal
        .getByLabel(`Access level for ${userB.email}`)
        .selectOption('edit');
      await reopenedModal
        .getByRole('button', { name: 'Close share dialog' })
        .click();

      // User B reloads, sees Can edit, edits item, and still cannot share or delete
      await pageB.reload();
      const editableCardB = getNoteCard(pageB, originalText);
      await expect(editableCardB.getByTestId('shared-access-badge')).toContainText(
        'Can edit'
      );
      await expect(editableCardB.getByRole('button', { name: 'Share note' })).toHaveCount(0);
      await expect(editableCardB.getByTitle('Delete note')).toHaveCount(0);

      await editableCardB.getByTitle('Edit note', { exact: true }).click({ force: true });
      const editor = pageB
        .locator('[data-testid="wysiwyg-editor"] [role="textbox"]')
        .first();
      await editor.click();
      await pageB.keyboard.press('ControlOrMeta+a');
      await editor.fill(updatedText);
      const saveResponsePromise = pageB.waitForResponse(
        (res) =>
          res.request().method() === 'POST' &&
          res.url().startsWith('http://127.0.0.1:3005/')
      );
      await pageB
        .locator('[data-testid="wysiwyg-editor"]')
        .getByRole('button', { name: 'Save' })
        .click();
      await expect(getNoteCard(pageB, updatedText)).toBeVisible();
      await saveResponsePromise;

      // Owner & User C see the edited text
      await page.reload();
      const ownerUpdatedCard = getNoteCard(page, updatedText);
      await expect(ownerUpdatedCard).toBeVisible();

      await pageC.reload();
      await expect(getNoteCard(pageC, updatedText)).toBeVisible();

      // Owner revokes User B access -> User B no longer sees the item
      await ownerUpdatedCard.getByTestId('owner-shared-badge').click();
      await page
        .getByTestId('share-modal')
        .getByRole('button', { name: `Remove access for ${userB.email}` })
        .click();
      await expect(
        page.getByTestId('share-modal').getByTestId(`share-row-${userB.email}`)
      ).toHaveCount(0);
      await page
        .getByTestId('share-modal')
        .getByRole('button', { name: 'Close share dialog' })
        .click();

      await pageB.reload();
      await expect(getNoteCard(pageB, updatedText)).toHaveCount(0);

      // Cleanup
      await deleteNoteIfPresent(page, updatedText);
    } finally {
      await userB.context.close();
      await userC.context.close();
    }
  });
});
