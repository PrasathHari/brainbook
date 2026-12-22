import { test, expect } from '@playwright/test';
import { deleteNoteIfPresent, getNoteCard } from './helpers';

test.describe('Offline PWA Support & IndexedDB Sync Queue', () => {
  test('registers service worker, caches app shell, queues new task offline across reload, and syncs when back online', async ({
    context,
    page,
  }) => {
    const uid = Date.now();
    const offlineTask = `Buy offline coffee beans ${uid}`;
    const offlineEdited = `Buy offline espresso beans ${uid}`;
    const postReloadTask = `Post reload offline note ${uid}`;
    const postReloadEdited = `Post reload offline edited ${uid}`;

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');

    // Wait for service worker to register and warm-cache "/"
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            if (!('caches' in window)) return false;
            const match = await caches.match('/');
            return Boolean(match);
          }),
        { timeout: 10_000 }
      )
      .toBe(true);

    // Online indicators should be visible before going offline
    await expect(page.getByTestId('connection-status')).toContainText('Online');
    await expect(page.getByTestId('capture-offline-indicator')).toHaveCount(0);

    // Turn network OFF
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));

    await expect(page.getByTestId('connection-status')).toContainText('Offline');
    await expect(page.getByTestId('capture-offline-indicator')).toContainText(
      /Offline · Saved locally/i
    );
    await expect(
      page.getByText(/You're offline — changes are saved locally/i)
    ).toBeVisible();

    // Add a task while completely offline
    const input = page.getByPlaceholder("What's on your mind? (Hit Enter to save)");
    await input.fill(offlineTask);
    await input.press('Enter');

    const offlineCard = getNoteCard(page, offlineTask);
    await expect(offlineCard).toBeVisible();
    await expect(offlineCard).toHaveAttribute('data-note-id', /^offline-/);
    await expect(offlineCard.getByText('Pending sync')).toBeVisible();
    await expect(page.getByText('1 pending')).toBeVisible();

    // Edit the offline task via WYSIWYG while still offline
    await offlineCard.getByTitle('Edit note', { exact: true }).click({ force: true });
    await expect(page.getByTestId('editor-mode-indicator')).toContainText(
      /Offline edit · Saved locally/i
    );
    const editor = page.locator('[data-testid="wysiwyg-editor"] [role="textbox"]').first();
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await editor.fill(offlineEdited);
    await page.locator('[data-testid="wysiwyg-editor"]').getByRole('button', { name: 'Save' }).click();

    await expect(getNoteCard(page, offlineEdited)).toBeVisible();

    // Reload the app while STILL offline -> SW serves app shell & IndexedDB preserves the task (no redirect to /login)
    await page.reload();
    await expect(page).toHaveURL(/http:\/\/127\.0\.0\.1:3005\/?$/);
    await expect(
      page.getByText(/You're offline — changes are saved locally/i)
    ).toBeVisible();
    const reloadedOfflineCard = getNoteCard(page, offlineEdited);
    await expect(reloadedOfflineCard).toBeVisible();
    await expect(reloadedOfflineCard.getByText('Pending sync')).toBeVisible();

    // Verify React hydrated properly after offline reload:
    // 1. Collapse & expand works
    await reloadedOfflineCard.getByRole('button', { name: 'Collapse card' }).click({ force: true });
    await expect(reloadedOfflineCard.getByRole('button', { name: 'Expand card' })).toBeVisible();
    await reloadedOfflineCard.getByRole('button', { name: 'Expand card' }).click({ force: true });
    await expect(reloadedOfflineCard.getByRole('button', { name: 'Collapse card' })).toBeVisible();

    // 2. Creating a new item works after offline reload
    await input.fill(postReloadTask);
    await input.press('Enter');
    const postReloadCard = getNoteCard(page, postReloadTask);
    await expect(postReloadCard).toBeVisible();
    await expect(postReloadCard).toHaveAttribute('data-note-id', /^offline-/);

    // 3. Editing an item works after offline reload
    await postReloadCard.getByTitle('Edit note', { exact: true }).click({ force: true });
    await expect(page.getByTestId('editor-mode-indicator')).toContainText(
      /Offline edit · Saved locally/i
    );
    const postReloadEditor = page
      .locator('[data-testid="wysiwyg-editor"] [role="textbox"]')
      .first();
    await postReloadEditor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await postReloadEditor.fill(postReloadEdited);
    await page
      .locator('[data-testid="wysiwyg-editor"]')
      .getByRole('button', { name: 'Save' })
      .click();
    await expect(getNoteCard(page, postReloadEdited)).toBeVisible();
    await expect(page.getByText('2 pending')).toBeVisible();

    // Restore network connection -> triggers automatic sync & AI categorisation
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    const syncedCard = getNoteCard(page, offlineEdited);
    const syncedPostReloadCard = getNoteCard(page, postReloadEdited);
    await expect(syncedCard).toHaveAttribute('data-note-id', /^(?!offline-)/, {
      timeout: 15_000,
    });
    await expect(syncedPostReloadCard).toHaveAttribute(
      'data-note-id',
      /^(?!offline-)/,
      { timeout: 15_000 }
    );
    await expect(syncedCard.getByText('Pending sync')).toHaveCount(0);
    await expect(
      page.getByText(/You're offline — changes are saved locally/i)
    ).toHaveCount(0);

    // Reload online to verify persistence in Postgres and Online editing indicator
    await page.reload();
    await expect(page.getByTestId('connection-status')).toContainText('Online');
    const persistedCard = getNoteCard(page, offlineEdited);
    await expect(persistedCard).toBeVisible();
    await expect(getNoteCard(page, postReloadEdited)).toBeVisible();

    await persistedCard.getByTitle('Edit note', { exact: true }).click({ force: true });
    await expect(page.getByTestId('editor-mode-indicator')).toContainText(
      /Online · Syncs immediately/i
    );
    await page.locator('[data-testid="wysiwyg-editor"]').getByRole('button', { name: 'Cancel' }).click();

    expect(pageErrors).toEqual([]);

    // Cleanup
    await deleteNoteIfPresent(page, offlineEdited);
    await deleteNoteIfPresent(page, postReloadEdited);
  });
});

test.describe('Offline Login Guard', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('blocks Google OAuth redirect when offline on /login', async ({
    context,
    page,
  }) => {
    await page.goto('/login');
    await expect(
      page.getByRole('button', { name: 'Continue with Google' })
    ).toBeVisible();

    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));

    await expect(
      page.getByText(/You're offline/i)
    ).toBeVisible();

    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(
      page.getByText(/Connect to the internet before signing in with Google/i)
    ).toBeVisible();
  });
});
