import { test, expect } from '@playwright/test';
import { captureNote, deleteNoteIfPresent, getNoteCard } from './helpers';

test.describe('Labels / Tags, Category Filter & Full-Text Search', () => {
  test('creates multi-item tags, filters by tag and category, searches with Cmd+K, and removes tags', async ({
    page,
  }) => {
    const uid = Date.now();
    const milkNote = `Buy organic almond milk ${uid}`;
    const breadNote = `Pick up sourdough bread ${uid}`;
    const songNote = `Check out Nujabes Feather ${uid}`;

    await page.goto('/');

    const c1 = await captureNote(page, milkNote);
    const c2 = await captureNote(page, breadNote);
    const c3 = await captureNote(page, songNote);

    await expect(c3.getByText('Classifying...')).toBeHidden({ timeout: 25_000 });

    // Override categories cleanly for deterministic category filter verification
    await c1
      .locator('button[title="Click to change category"], button:has-text("Tag category")')
      .first()
      .click();
    await c1.locator('div.z-40').getByRole('button', { name: /wishlist/i }).click();

    await c3
      .locator('button[title="Click to change category"], button:has-text("Tag category")')
      .first()
      .click();
    await c3.locator('div.z-40').getByRole('button', { name: /music/i }).click();

    // 1. Create a label "weekly-shop" on milkNote
    await c1.getByTitle('Add tag').click();
    await c1.getByPlaceholder('e.g. weekly-shop').fill('weekly-shop');
    await c1.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(c1.getByText('#weekly-shop').first()).toBeVisible();
    // Close popover by clicking backdrop
    await page.locator('.fixed.inset-0.z-30').click();

    // 2. Assign existing "weekly-shop" label to breadNote + create a second label "urgent"
    await c2.getByTitle('Add tag').click();
    await c2.getByRole('button', { name: '#weekly-shop' }).click();
    await c2.getByPlaceholder('e.g. weekly-shop').fill('urgent');
    await c2.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(c2.getByText('#weekly-shop').first()).toBeVisible();
    await expect(c2.getByText('#urgent').first()).toBeVisible();
    await page.locator('.fixed.inset-0.z-30').click();

    // Persist labels across reload
    await page.reload();
    await expect(getNoteCard(page, milkNote).getByText('#weekly-shop')).toBeVisible();
    await expect(getNoteCard(page, breadNote).getByText('#weekly-shop')).toBeVisible();
    await expect(getNoteCard(page, breadNote).getByText('#urgent')).toBeVisible();

    // 3. Filter by #weekly-shop tag
    const tagBar = page.locator('section', { hasText: 'Tags:' });
    await tagBar.getByRole('button', { name: /#weekly-shop/ }).click();
    await expect(getNoteCard(page, milkNote)).toBeVisible();
    await expect(getNoteCard(page, breadNote)).toBeVisible();
    await expect(getNoteCard(page, songNote)).toHaveCount(0);

    // Clear tag filter
    await tagBar.getByRole('button', { name: 'Clear tag filter' }).click();
    await expect(getNoteCard(page, songNote)).toBeVisible();

    // 4. Filter by Category chip ("music")
    const categoryBar = page.locator('section', { has: page.getByRole('button', { name: /^All/ }) });
    await categoryBar.getByRole('button', { name: /music/i }).click();
    await expect(getNoteCard(page, songNote)).toBeVisible();
    await expect(getNoteCard(page, milkNote)).toHaveCount(0);

    // Back to All
    await categoryBar.getByRole('button', { name: /^All/ }).click();
    await expect(getNoteCard(page, milkNote)).toBeVisible();

    // 5. Search bar + Ctrl/Cmd+K shortcut (search by content & #tag)
    const searchInput = page.getByPlaceholder(
      'Search notes, categories, #labels... (Cmd+K)'
    );
    await page.keyboard.press('Control+k');
    await expect(searchInput).toBeFocused();

    await searchInput.fill('#urgent');
    await expect(getNoteCard(page, breadNote)).toBeVisible();
    await expect(getNoteCard(page, milkNote)).toHaveCount(0);
    await expect(page.getByText(/Showing 1 of/)).toBeVisible();

    await page.getByTitle('Clear search').click();
    await expect(getNoteCard(page, milkNote)).toBeVisible();

    // 6. Remove #urgent tag from breadNote
    const breadCard = getNoteCard(page, breadNote);
    await breadCard
      .locator('span', { hasText: '#urgent' })
      .getByTitle('Remove tag')
      .click();
    await expect(breadCard.getByText('#urgent')).toHaveCount(0);

    // Cleanup
    await deleteNoteIfPresent(page, milkNote);
    await deleteNoteIfPresent(page, breadNote);
    await deleteNoteIfPresent(page, songNote);
  });
});
