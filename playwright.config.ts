import { defineConfig, devices } from '@playwright/test';
import * as dotenv from 'dotenv';

dotenv.config();

/**
 * One project per system keeps runs filterable (`npx playwright test
 * --project=policy-center`) while still allowing a full-suite run across
 * all systems. Cross-system tests get their own project since they need
 * more than one system configured.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 4 : undefined,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'policy-center', testDir: './tests/policy-center' },
    { name: 'claim-center', testDir: './tests/claim-center' },
    { name: 'billing-center', testDir: './tests/billing-center' },
    { name: 'salesforce', testDir: './tests/salesforce' },
    { name: 'cross-system', testDir: './tests/cross-system' },
  ],
});
