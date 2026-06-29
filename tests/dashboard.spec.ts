import { test, expect } from '@playwright/test';

/**
 * These tests inherit the saved session from `auth.setup.ts` via the
 * `storageState` configured on the project in playwright.config.ts.
 *
 * There is NO login code here — the page loads already authenticated because
 * the cookies/localStorage are injected into the browser context before the
 * test starts.
 */
test.describe('Authenticated dashboard', () => {
  test('shows the logged-in user', async ({ page }) => {
    await page.goto('/');

    // We land on the app already logged in.
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  test('can open the account page', async ({ page }) => {
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible();
  });
});
