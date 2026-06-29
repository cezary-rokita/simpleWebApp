import { test as setup, expect } from '@playwright/test';
import path from 'node:path';

/**
 * Where the authenticated session is stored. This file holds the cookies and
 * localStorage captured after a successful login. It is git-ignored.
 */
export const authFile = path.join(__dirname, '../playwright/.auth/user.json');

const USERNAME = process.env.TEST_USERNAME ?? 'test-user@example.com';
const PASSWORD = process.env.TEST_PASSWORD ?? 'super-secret-password';

/**
 * Runs once before the real test suite (it's its own Playwright project that
 * the others depend on). Logs in through the UI, then writes the resulting
 * cookies/localStorage to `authFile` so other tests can reuse the session.
 */
setup('authenticate', async ({ page }) => {
  // 1. Go to the login page and submit credentials.
  await page.goto('/login');
  await page.getByLabel('Email').fill(USERNAME);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // 2. Wait for a signal that login actually succeeded BEFORE saving state.
  //    Otherwise you might persist a half-finished, unauthenticated session.
  //    Use whatever proves you're logged in: a redirect, a "Sign out" button,
  //    a user avatar, etc.
  await page.waitForURL('/');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();

  // 3. Persist cookies + localStorage to disk.
  await page.context().storageState({ path: authFile });
});
