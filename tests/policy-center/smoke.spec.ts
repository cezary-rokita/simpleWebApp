import { expect, test } from '../../src/fixtures';

// Default behavior: role "default", storageState 'reuse' — the first test
// (across ALL workers) logs in and caches the session; everyone else reuses it.
test.describe('PolicyCenter smoke', () => {
  test('desktop is reachable with a reused session', async ({ pc }) => {
    await pc.open('/');
    expect(await pc.isLoggedIn()).toBe(true);
  });

  test('logger steps show up in the report', async ({ pc, logger }) => {
    await logger.step('open PC desktop', async () => {
      await pc.open('/');
    });
    logger.info('custom framework log line');
  });
});

// Per-block override: different user, still cached (separate state file).
test.describe('PolicyCenter as underwriter', () => {
  test.use({ pcAuth: { user: 'underwriter' } });

  test('underwriter sees the desktop', async ({ pc }) => {
    await pc.open('/');
    expect(await pc.isLoggedIn()).toBe(true);
  });
});

// Per-block override: no cached session at all — this test performs a real
// UI login in its own context and never touches the shared .auth/ cache.
test.describe('PolicyCenter fresh login', () => {
  test.use({ pcAuth: { user: 'underwriter', storageState: 'fresh', perWorker: true } });

  test('fresh login lands on the desktop', async ({ pc }) => {
    expect(await pc.isLoggedIn()).toBe(true);
  });
});

// storageState 'none': start unauthenticated, e.g. to test the login page itself.
test.describe('PolicyCenter login page', () => {
  test.use({ pcAuth: { user: 'default', storageState: 'none' } });

  test('unauthenticated visit shows the login form', async ({ pc }) => {
    await pc.open('/');
    await expect(pc.page.locator('input[name$="username"]')).toBeVisible();
  });
});
