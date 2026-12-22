import { test, expect } from '@playwright/test';

test.describe('Authentication, Route Protection, Dark Mode & PWA', () => {
  test.describe('Unauthenticated access', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('redirects unauthenticated visitors from / and /archive to /login', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page).toHaveURL(/\/login/);
      await expect(
        page.getByRole('heading', { name: 'Capture at the speed of thought.' })
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Continue with Google' })
      ).toBeVisible();

      await page.goto('/archive');
      await expect(page).toHaveURL(/\/login/);

      const unauthApi = await page.request.post('/api/categorise', {
        data: { noteId: 'test', content: 'test', userId: 'test' },
      });
      expect(unauthApi.status()).toBe(401);
    });

    test('completes Google OAuth PKCE flow via /auth/callback, seeds categories, and signs out', async ({
      page,
    }) => {
      await page.goto('/login');
      await page.getByRole('button', { name: 'Continue with Google' }).click();

      // Should exchange code at /auth/callback, seed user & categories, and land on /
      await expect(page).toHaveURL(/http:\/\/127\.0\.0\.1:3005\/?$/);
      await expect(page.getByRole('heading', { name: 'BrainBook' })).toBeVisible();

      // Default seeded categories should be visible in filter bar
      await expect(page.getByRole('button', { name: /wishlist/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /todo/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /music/i })).toBeVisible();

      // Sign out via UserMenu
      await page.getByTitle('OAuth E2E User').click();
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(/\/login/);
    });
  });

  test('authenticated user loads main page and dark mode persists across reload', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'BrainBook' })).toBeVisible();
    await expect(
      page.getByPlaceholder("What's on your mind? (Hit Enter to save)")
    ).toBeVisible();

    const html = page.locator('html');
    const toggle = page.getByRole('button', { name: 'Toggle theme' });

    const initiallyDark = await html.evaluate((el) =>
      el.classList.contains('dark')
    );

    await toggle.click();
    await expect(html).toHaveClass(initiallyDark ? /^(?!.*\bdark\b).*$/ : /\bdark\b/);

    // Verify localStorage persistence across full reload
    await page.reload();
    await expect(html).toHaveClass(initiallyDark ? /^(?!.*\bdark\b).*$/ : /\bdark\b/);

    // Restore original theme
    await page.getByRole('button', { name: 'Toggle theme' }).click();
  });

  test('PWA manifest and icons are served cleanly', async ({ request }) => {
    const manifestRes = await request.get('/manifest.json');
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe('BrainBook');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    const icon192 = await request.get('/icons/icon-192x192.png');
    expect(icon192.status()).toBe(200);

    const icon512 = await request.get('/icons/icon-512x512.png');
    expect(icon512.status()).toBe(200);

    const iconSvg = await request.get('/icons/icon.svg');
    expect(iconSvg.status()).toBe(200);
  });

  test('categorise API rejects incomplete payloads and mismatched userId', async ({
    request,
  }) => {
    const incompleteRes = await request.post('/api/categorise', {
      data: { content: 'test' },
    });
    expect(incompleteRes.status()).toBe(400);

    const forbiddenRes = await request.post('/api/categorise', {
      data: {
        noteId: '00000000-0000-0000-0000-000000000000',
        content: 'test',
        userId: '00000000-0000-0000-0000-000000000001',
      },
    });
    expect(forbiddenRes.status()).toBe(403);
  });
});
