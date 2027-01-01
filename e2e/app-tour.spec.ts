import { test, expect } from '@playwright/test';

test.describe('Guided User Tour', () => {
  test('walks through all tour steps and persists completion', async ({
    page,
  }) => {
    await page.goto('/');

    // Tour does not block initial view
    const dialog = page.getByTestId('app-tour-dialog');
    await expect(dialog).toHaveCount(0);

    // Launch tour from header button
    await page.getByTestId('start-tour-btn').click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Step 1 of 6');
    await expect(dialog).toContainText('Quick Capture');

    // Step 2: WYSIWYG Rich Editor
    await dialog.getByRole('button', { name: 'Next' }).click();
    await expect(dialog).toContainText('Step 2 of 6');
    await expect(dialog).toContainText('WYSIWYG Rich Editor');

    // Back returns to Step 1
    await dialog.getByRole('button', { name: 'Back' }).click();
    await expect(dialog).toContainText('Step 1 of 6');

    // Step through remaining topics requested for onboarding
    await dialog.getByRole('button', { name: 'Next' }).click(); // Step 2
    await dialog.getByRole('button', { name: 'Next' }).click(); // Step 3
    await expect(dialog).toContainText('Category Tagging');

    await dialog.getByRole('button', { name: 'Next' }).click(); // Step 4
    await expect(dialog).toContainText('Due Dates & Overdue Banner');

    await dialog.getByRole('button', { name: 'Next' }).click(); // Step 5
    await expect(dialog).toContainText('Custom Tags (#labels)');

    await dialog.getByRole('button', { name: 'Next' }).click(); // Step 6
    await expect(dialog).toContainText('User Sharing & Access Control');

    await dialog.getByRole('button', { name: 'Finish' }).click();
    await expect(dialog).toHaveCount(0);

    const completed = await page.evaluate(() =>
      window.localStorage.getItem('brainbook_tour_completed')
    );
    expect(completed).toBe('true');

    // Replay from UserMenu and dismiss with Escape
    await page.getByTitle('BrainBook E2E User').click();
    await page.getByRole('button', { name: 'Take a tour' }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
