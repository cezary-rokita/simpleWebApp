import { defineConfig, devices } from '@playwright/test';

/**
 * Base URL of the app under test. Override with BASE_URL env var.
 */
const baseURL = process.env.BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'html',

  use: {
    baseURL,
    trace: 'on-first-retry',
  },

  projects: [
    // 1. The "setup" project runs first. It logs in once and saves the
    //    authenticated session (cookies + localStorage) to a file.
    {
      name: 'setup',
      testMatch: /.*\.setup\.ts/,
    },

    // 2. Real test projects DEPEND ON "setup" (so it runs first) and load the
    //    saved session via storageState. Every test starts already logged in —
    //    no login UI is exercised.
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/user.json',
      },
      dependencies: ['setup'],
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        storageState: 'playwright/.auth/user.json',
      },
      dependencies: ['setup'],
    },
  ],
});
