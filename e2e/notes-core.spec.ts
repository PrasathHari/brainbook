import { test, expect } from '@playwright/test';
import { captureNote, deleteNoteIfPresent, getNoteCard } from './helpers';

test.describe('Core Notes: Capture, Categories, WYSIWYG Edit, Pin, Due Date', () => {
  test('captures note, assigns category, sets due date, edits inline with WYSIWYG, and pins', async ({
    page,
  }) => {
    const uniqueSuffix = Date.now();
    const initialText = `Buy ergonomic keyboard ${uniqueSuffix}`;
    const editedText = `Buy split mechanical keyboard ${uniqueSuffix}`;
    const secondText = `Listen to Random Access Memories ${uniqueSuffix}`;

    await page.goto('/');

    // 1. Capture first note (optimistic render + DB save)
    await captureNote(page, initialText);

    // Reload to verify DB persistence
    await page.reload();
    const reloadedCard1 = getNoteCard(page, initialText);
    await expect(reloadedCard1).toBeVisible();

    // 2. Category Override -> change to "todo"
    const categoryButton = reloadedCard1
      .locator('button[title="Click to change category"], button:has-text("Tag category")')
      .first();
    await categoryButton.click();
    await reloadedCard1.locator('div.z-40').getByRole('button', { name: /todo/i }).click();
    await expect(
      reloadedCard1.locator('button[title="Click to change category"]')
    ).toContainText(/todo/i);

    // 3. Due Date on TODO note -> moves into collapsed Due/Overdue container
    const dueBtn = reloadedCard1.getByTitle('Set due date');
    await expect(dueBtn).toBeVisible();
    await dueBtn.click();
    await reloadedCard1.getByRole('button', { name: 'Today' }).click();
    await expect(page.getByTestId('overdue-banner')).toContainText(/1 item due or overdue/i);

    await page.reload();
    await expect(page.getByTestId('overdue-banner')).toHaveAttribute('aria-expanded', 'false');
    await page.getByTestId('overdue-banner').click();
    const cardAfterDue = getNoteCard(page, initialText);
    await expect(cardAfterDue.getByText('Due Today')).toBeVisible();

    // 4. Inline WYSIWYG Edit: Escape cancels, Save persists
    await cardAfterDue.getByTitle('Click to edit note').click();
    const editorWrapper = page.locator('[data-testid="wysiwyg-editor"]').first();
    const editorTextbox = editorWrapper.getByRole('textbox', {
      name: 'Edit note content',
    });
    await expect(editorTextbox).toBeVisible();
    await editorTextbox.click();
    await page.keyboard.press('ControlOrMeta+a');
    await editorTextbox.fill('Temporary cancelled edit');
    await editorTextbox.press('Escape');
    await expect(cardAfterDue.getByText(initialText)).toBeVisible();

    // Now edit with WYSIWYG Bold formatting & save
    await cardAfterDue.getByTitle('Edit note', { exact: true }).click({ force: true });
    await expect(editorTextbox).toBeVisible();
    await editorTextbox.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await editorWrapper.getByRole('button', { name: 'Bold' }).click();
    await editorTextbox.pressSequentially(editedText);
    await editorWrapper.getByRole('button', { name: 'Save' }).click();

    const editedCard = getNoteCard(page, editedText);
    await expect(editedCard).toBeVisible();
    await expect(editedCard.locator('strong')).toContainText(editedText);

    await page.reload();
    await page.getByTestId('overdue-banner').click();
    const editedCardReloaded = getNoteCard(page, editedText);
    await expect(editedCardReloaded).toBeVisible();
    await expect(editedCardReloaded.locator('strong')).toContainText(editedText);

    // 5. Pin / Unpin ordering
    await captureNote(page, secondText);

    // Pin the first (lower) note so it moves above secondText, waiting for the Server Action to commit
    const cardToPin = getNoteCard(page, editedText);
    await Promise.all([
      page.waitForResponse(
        (res) => res.request().method() === 'POST' && res.status() === 200
      ),
      cardToPin.getByTitle('Pin to top').click({ force: true }),
    ]);
    await page.reload();
    await page.getByTestId('overdue-banner').click();

    const cards = page.locator('div[data-note-id]');
    await expect(cards.first()).toContainText(editedText);

    // Unpin to restore normal order
    await getNoteCard(page, editedText).getByTitle('Unpin note').click({ force: true });

    // Cleanup
    await deleteNoteIfPresent(page, editedText);
    await deleteNoteIfPresent(page, secondText);
  });

  test('WYSIWYG editor supports formatting toolbar, checklists, links, and interactive checkbox toggling', async ({
    page,
  }) => {
    const uid = Date.now();
    const baseTitle = `Sprint Checklist ${uid}`;

    await page.goto('/');
    const card = await captureNote(page, baseTitle);

    // Open WYSIWYG editor
    await card.getByTitle('Edit note', { exact: true }).click({ force: true });
    const editorWrapper = page.locator('[data-testid="wysiwyg-editor"]').first();
    const editorTextbox = editorWrapper.getByRole('textbox', {
      name: 'Edit note content',
    });
    await expect(editorTextbox).toBeVisible();

    // Add a checklist item + italic link text
    await editorTextbox.click();
    await page.keyboard.press('Enter');
    await editorWrapper.getByRole('button', { name: 'Checklist' }).click();
    await editorTextbox.pressSequentially('Review PR');
    await page.keyboard.press('Enter');
    await editorTextbox.pressSequentially('Deploy build');

    // Add an inline link on a new line outside the checklist
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await editorWrapper.getByRole('button', { name: 'Italic' }).click();
    await editorTextbox.pressSequentially('Docs');
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+ArrowLeft');
    }
    await editorWrapper.getByRole('button', { name: 'Add link' }).click();
    await editorWrapper.getByPlaceholder('https://example.com').fill('https://example.com/docs');
    await editorWrapper.getByRole('button', { name: 'Apply' }).click();

    await editorWrapper.getByRole('button', { name: 'Save' }).click();

    // Verify rendered rich content
    const richCard = getNoteCard(page, baseTitle);
    await expect(richCard.locator('ul[data-type="taskList"]')).toBeVisible();
    await expect(richCard.locator('ul[data-type="taskList"] li')).toHaveCount(2);
    await expect(richCard.locator('a[href="https://example.com/docs"]')).toBeVisible();

    // Toggle the first checklist checkbox directly from view mode (without opening editor)
    const firstCheckbox = richCard
      .locator('ul[data-type="taskList"] input[type="checkbox"]')
      .first();
    await firstCheckbox.click();

    await expect(
      richCard.locator('ul[data-type="taskList"] li').first()
    ).toHaveAttribute('data-checked', 'true');

    // Verify checked state persists across reload
    await page.reload();
    const reloaded = getNoteCard(page, baseTitle);
    await expect(
      reloaded.locator('ul[data-type="taskList"] li').first()
    ).toHaveAttribute('data-checked', 'true');

    // Verify search still works across rich text HTML
    const searchInput = page.getByPlaceholder(
      'Search notes, categories, #labels... (Cmd+K)'
    );
    await searchInput.fill('Review PR');
    await expect(reloaded).toBeVisible();
    await page.getByTitle('Clear search').click();

    // Cleanup
    await deleteNoteIfPresent(page, baseTitle);
  });

  test('supports on-demand WYSIWYG editor when creating a new item', async ({
    page,
  }) => {
    const uid = Date.now();
    const draftTitle = `Rich capture ${uid}`;

    await page.goto('/');

    const quickInput = page.getByPlaceholder("What's on your mind? (Hit Enter to save)");
    await quickInput.fill(draftTitle);
    await page.getByTestId('toggle-rich-capture').click();

    const richContainer = page.getByTestId('rich-capture-container');
    await expect(richContainer).toBeVisible();

    const richTextbox = richContainer.getByRole('textbox', {
      name: 'New note content',
    });
    await expect(richTextbox).toContainText(draftTitle);

    // Add a checklist item inside the new note before saving
    await richTextbox.press('Enter');
    await richContainer.getByRole('button', { name: 'Checklist' }).click();
    await richTextbox.pressSequentially('First rich task');
    await richContainer.getByRole('button', { name: 'Save note' }).click();

    // Returns to fast capture input and renders persisted rich note
    await expect(quickInput).toBeVisible();
    const createdCard = getNoteCard(page, draftTitle);
    await expect(createdCard).toBeVisible();
    await expect(createdCard).toHaveAttribute('data-note-id', /^(?!temp-)/);
    await expect(createdCard.locator('ul[data-type="taskList"] li')).toHaveCount(1);
    await expect(createdCard).toContainText('First rich task');

    // Verify persistence across reload
    await page.reload();
    const reloadedCard = getNoteCard(page, draftTitle);
    await expect(reloadedCard.locator('ul[data-type="taskList"] li')).toHaveCount(1);
    await expect(reloadedCard).toContainText('First rich task');

    // Cleanup
    await deleteNoteIfPresent(page, draftTitle);
  });
});
