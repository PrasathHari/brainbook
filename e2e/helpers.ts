import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Locate the outer NoteCard wrapper matching the given note text.
 */
export function getNoteCard(page: Page, text: string): Locator {
  return page.locator('div[data-note-id]').filter({ hasText: text });
}

/**
 * Create a note through the CaptureInput UI and wait for it to persist in the DB.
 */
export async function captureNote(page: Page, content: string): Promise<Locator> {
  const input = page.getByPlaceholder("What's on your mind? (Hit Enter to save)");
  await expect(input).toBeVisible();
  await input.fill(content);
  await input.press('Enter');

  const card = getNoteCard(page, content);
  await expect(card).toBeVisible();
  // Wait until optimistic temp-* ID is replaced by real persisted UUID
  await expect(card).toHaveAttribute('data-note-id', /^(?!temp-)/);
  return card;
}

/**
 * Delete all visible active notes matching content via UI.
 */
export async function deleteNoteIfPresent(page: Page, content: string) {
  const card = getNoteCard(page, content);
  if ((await card.count()) > 0) {
    const deleteBtn = card.first().getByTitle('Delete note');
    await deleteBtn.click({ force: true });
    await expect(card).toHaveCount(0);
  }
}
