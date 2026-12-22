import { test, expect } from '@playwright/test';
import { captureNote, deleteNoteIfPresent, getNoteCard } from './helpers';

test.describe('Collapse All / Expand, Drag-and-Drop Priority & Swipe to Delete', () => {
  test('collapses and expands individual/all items and persists drag-and-drop priority order', async ({
    page,
  }) => {
    const uid = Date.now();
    const item1 = `Priority item one ${uid}`;
    const item2 = `Priority item two ${uid}`;
    const item3 = `Priority item three ${uid}`;

    await page.goto('/');

    await captureNote(page, item1);
    await captureNote(page, item2);
    await captureNote(page, item3);

    // Initial order: newest at top -> [item3, item2, item1]
    const cards = page.locator('div[data-note-id]');
    await expect(cards.nth(0)).toContainText(item3);
    await expect(cards.nth(1)).toContainText(item2);
    await expect(cards.nth(2)).toContainText(item1);

    // 1. Collapse all items
    await page.getByRole('button', { name: 'Collapse all' }).click();
    await expect(page.getByRole('button', { name: 'Expand all' })).toBeVisible();
    await expect(getNoteCard(page, item3).getByLabel('Expand card')).toBeVisible();
    await expect(getNoteCard(page, item1).getByLabel('Expand card')).toBeVisible();

    // Expand just item2 individually while others stay collapsed
    await getNoteCard(page, item2).getByLabel('Expand card').click();
    await expect(getNoteCard(page, item2).getByLabel('Collapse card')).toBeVisible();
    await expect(getNoteCard(page, item3).getByLabel('Expand card')).toBeVisible();

    // Collapse item2 back so all 3 are compact before drag-and-drop test
    await getNoteCard(page, item2).getByLabel('Collapse card').click();

    // 2. Drag bottom item (item1) above top item (item3) using pointer drag handle
    const sourceHandle = getNoteCard(page, item1).getByLabel(
      'Drag to reorder priority'
    );
    const targetCard = getNoteCard(page, item3);

    const sourceBox = await sourceHandle.boundingBox();
    const targetBox = await targetCard.boundingBox();
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();

    const startX = sourceBox!.x + sourceBox!.width / 2;
    const startY = sourceBox!.y + sourceBox!.height / 2;
    const endX = startX;
    const endY = targetBox!.y + 8;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 12 });
    await page.mouse.up();

    // item1 should now be first: [item1, item3, item2]
    await expect(cards.nth(0)).toContainText(item1);
    await expect(cards.nth(1)).toContainText(item3);
    await expect(cards.nth(2)).toContainText(item2);

    // Verify order persisted in Supabase Postgres across reload
    await page.reload();
    await expect(cards.nth(0)).toContainText(item1);
    await expect(cards.nth(1)).toContainText(item3);
    await expect(cards.nth(2)).toContainText(item2);

    // 3. Keyboard ArrowDown on drag handle moves item1 down one slot -> [item3, item1, item2]
    const handleAfterReload = getNoteCard(page, item1).getByLabel(
      'Drag to reorder priority'
    );
    await handleAfterReload.focus();
    await page.keyboard.press('ArrowDown');

    await expect(cards.nth(0)).toContainText(item3);
    await expect(cards.nth(1)).toContainText(item1);
    await expect(cards.nth(2)).toContainText(item2);

    // Collapse all then Expand all items after reload
    await page.getByRole('button', { name: 'Collapse all' }).click();
    await expect(page.getByRole('button', { name: 'Expand all' })).toBeVisible();
    await page.getByRole('button', { name: 'Expand all' }).click();
    await expect(getNoteCard(page, item1).getByLabel('Collapse card')).toBeVisible();

    // Cleanup
    await deleteNoteIfPresent(page, item1);
    await deleteNoteIfPresent(page, item2);
    await deleteNoteIfPresent(page, item3);
  });

  test('supports touch swipe-left to delete on mobile viewport', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      storageState: './playwright/.auth/user.json',
    });
    const page = await context.newPage();

    const uid = Date.now();
    const swipeNote = `Swipe to delete mobile note ${uid}`;

    await page.goto('/');
    const card = await captureNote(page, swipeNote);

    const cardInner = card.getByTestId('note-card-body');
    const box = await cardInner.boundingBox();
    expect(box).not.toBeNull();

    const startX = box!.x + box!.width * 0.8;
    const startY = box!.y + box!.height / 2;
    const endX = box!.x + box!.width * 0.1;

    // Dispatch touchstart, touchmove, touchend on the foreground card to simulate swipe left > 80px
    await cardInner.evaluate(
      (el, coords) => {
        const mkTouch = (x: number, y: number) =>
          new Touch({
            identifier: 1,
            target: el,
            clientX: x,
            clientY: y,
            pageX: x,
            pageY: y,
          });

        el.dispatchEvent(
          new TouchEvent('touchstart', {
            bubbles: true,
            cancelable: true,
            touches: [mkTouch(coords.startX, coords.startY)],
            changedTouches: [mkTouch(coords.startX, coords.startY)],
          })
        );
        el.dispatchEvent(
          new TouchEvent('touchmove', {
            bubbles: true,
            cancelable: true,
            touches: [mkTouch(coords.endX, coords.startY)],
            changedTouches: [mkTouch(coords.endX, coords.startY)],
          })
        );
        el.dispatchEvent(
          new TouchEvent('touchend', {
            bubbles: true,
            cancelable: true,
            touches: [],
            changedTouches: [mkTouch(coords.endX, coords.startY)],
          })
        );
      },
      { startX, startY, endX }
    );

    await expect(getNoteCard(page, swipeNote)).toHaveCount(0);

    await page.reload();
    await expect(getNoteCard(page, swipeNote)).toHaveCount(0);

    await context.close();
  });
});
