import { test, expect } from '@playwright/test';
import { captureNote, deleteNoteIfPresent, getNoteCard } from './helpers';

test.describe('Strike / Complete-to-Archive, Undo Toast & /archive Page', () => {
  test('completing a card archives and hides it, Undo restores it, and /archive sorts newest-first', async ({
    page,
  }) => {
    const uid = Date.now();
    const noteA = `First completed thought ${uid}`;
    const noteB = `Second completed thought ${uid}`;
    const noteC = `Third archived thought ${uid}`;

    await page.goto('/');

    await captureNote(page, noteA);
    await captureNote(page, noteB);
    await captureNote(page, noteC);

    // Pin noteA first to verify /archive ignores pin and sorts strictly by date descending
    await getNoteCard(page, noteA).getByTitle('Pin to top').click({ force: true });

    // 1. Complete noteB -> disappears from main view + Undo toast appears -> click Undo
    await getNoteCard(page, noteB)
      .getByRole('button', { name: 'Complete and archive note' })
      .click();

    await expect(getNoteCard(page, noteB)).toHaveCount(0);
    await expect(page.getByText('Completed & moved to Archive')).toBeVisible();

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(getNoteCard(page, noteB)).toBeVisible();

    // 2. Complete noteA first, then noteB, then archive noteC (with small spacing for timestamp order)
    await getNoteCard(page, noteA)
      .getByRole('button', { name: 'Complete and archive note' })
      .click();
    await expect(getNoteCard(page, noteA)).toHaveCount(0);

    await page.waitForTimeout(150);

    await getNoteCard(page, noteB)
      .getByRole('button', { name: 'Complete and archive note' })
      .click();
    await expect(getNoteCard(page, noteB)).toHaveCount(0);

    await page.waitForTimeout(150);

    await Promise.all([
      page.waitForResponse(
        (res) => res.request().method() === 'POST' && res.status() === 200
      ),
      getNoteCard(page, noteC).getByTitle('Archive note').click({ force: true }),
    ]);
    await expect(getNoteCard(page, noteC)).toHaveCount(0);

    // Main feed stays clean after reload
    await page.reload();
    await expect(getNoteCard(page, noteA)).toHaveCount(0);
    await expect(getNoteCard(page, noteB)).toHaveCount(0);
    await expect(getNoteCard(page, noteC)).toHaveCount(0);

    // 3. Open /archive via header link
    await page.getByTitle('View completed & archived notes').click();
    await expect(page).toHaveURL(/\/archive/);
    await expect(
      page.getByRole('heading', { name: 'Completed & Archived' })
    ).toBeVisible();

    // Verify descending date order: noteC (newest), then noteB, then noteA (oldest, even though pinned)
    const archivedCards = page.locator('div[data-note-id]');
    await expect(archivedCards).toHaveCount(3);
    await expect(archivedCards.nth(0)).toContainText(noteC);
    await expect(archivedCards.nth(1)).toContainText(noteB);
    await expect(archivedCards.nth(2)).toContainText(noteA);

    // Completed cards have line-through styling
    await expect(
      getNoteCard(page, noteB).locator('.line-through').first()
    ).toBeVisible();

    // Search inside /archive
    const archiveSearch = page.getByPlaceholder(
      'Search notes, categories, #labels... (Cmd+K)'
    );
    await archiveSearch.fill('Second completed');
    await expect(archivedCards).toHaveCount(1);
    await expect(archivedCards.first()).toContainText(noteB);
    await page.getByTitle('Clear search').click();
    await expect(archivedCards).toHaveCount(3);

    // 4. Restore noteB from /archive back to main view
    await getNoteCard(page, noteB)
      .getByRole('button', { name: 'Mark incomplete and restore to active feed' })
      .click();
    await expect(getNoteCard(page, noteB)).toHaveCount(0);

    await page.getByRole('link', { name: 'Active notes', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(getNoteCard(page, noteB)).toBeVisible();

    // Cleanup remaining notes on / and /archive
    await deleteNoteIfPresent(page, noteB);
    await page.goto('/archive');
    await deleteNoteIfPresent(page, noteA);
    await deleteNoteIfPresent(page, noteC);
  });
});
