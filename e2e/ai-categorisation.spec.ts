import { test, expect } from '@playwright/test';
import { captureNote, deleteNoteIfPresent } from './helpers';

test.describe('AI Auto-Categorisation, New Category Suggestions & Fallbacks', () => {
  test('auto-classifies notes into existing categories and falls back cleanly on short/invalid inputs', async ({
    page,
  }) => {
    const uid = Date.now();
    const todoNote = `Schedule dentist appointment ${uid}`;
    const shortNote = 'ok';
    const invalidJsonNote = `__AI_INVALID_JSON__ random thought ${uid}`;

    await page.goto('/');

    // 1. Existing category match (todo)
    const c1 = await captureNote(page, todoNote);
    await expect(c1.getByText('Classifying...')).toBeHidden({ timeout: 15_000 });
    await expect(
      c1.locator('button[title="Click to change category"]')
    ).toContainText(/todo/i);

    // 2. Short note (< 3 chars) -> misc
    const c2 = await captureNote(page, shortNote);
    await expect(c2.getByText('Classifying...')).toBeHidden({ timeout: 15_000 });
    await expect(
      c2.locator('button[title="Click to change category"]')
    ).toContainText(/misc/i);

    // 3. Invalid JSON from Gemini -> safe fallback to misc
    const c3 = await captureNote(page, invalidJsonNote);
    await expect(c3.getByText('Classifying...')).toBeHidden({ timeout: 15_000 });
    await expect(
      c3.locator('button[title="Click to change category"]')
    ).toContainText(/misc/i);

    // Cleanup
    await deleteNoteIfPresent(page, todoNote);
    await deleteNoteIfPresent(page, shortNote);
    await deleteNoteIfPresent(page, invalidJsonNote);
  });

  test('shows SuggestedCategoryBanner for new categories and handles Accept and Dismiss', async ({
    page,
  }) => {
    const uid = Date.now();
    const acceptNote = `__NEW_CAT_SUGGEST__ Read Designing Data-Intensive Applications ${uid}`;
    const dismissNote = `__NEW_CAT_SUGGEST__ Read The Pragmatic Programmer ${uid}`;

    await page.goto('/');

    // 1. Capture note that triggers a new category suggestion ("📚 book-rec")
    const cardAccept = await captureNote(page, acceptNote);
    await expect(cardAccept.getByText('Classifying...')).toBeHidden({
      timeout: 15_000,
    });

    await expect(page.getByText('New Category Suggested')).toBeVisible();
    await expect(page.getByText('📚 book-rec')).toBeVisible();

    // Accept the suggested category
    await page.getByRole('button', { name: 'Accept' }).first().click();

    // Banner disappears, note gets "book-rec" category, and category filter bar now includes "book-rec"
    await expect(
      cardAccept.locator('button[title="Click to change category"]')
    ).toContainText(/book-rec/i);

    const categoryBar = page.locator('section', {
      has: page.getByRole('button', { name: /^All/ }),
    });
    await expect(
      categoryBar.getByRole('button', { name: /book-rec/i })
    ).toBeVisible();

    // 2. Capture another note triggering suggestion, then Dismiss it -> falls back to misc
    const cardDismiss = await captureNote(page, dismissNote);
    await expect(cardDismiss.getByText('Classifying...')).toBeHidden({
      timeout: 15_000,
    });

    await expect(page.getByText('New Category Suggested')).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss' }).first().click();

    await expect(
      cardDismiss.locator('button[title="Click to change category"]')
    ).toContainText(/misc/i);

    // Cleanup
    await deleteNoteIfPresent(page, acceptNote);
    await deleteNoteIfPresent(page, dismissNote);
  });
});
