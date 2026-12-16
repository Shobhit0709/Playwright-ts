import { defineConfig, devices } from '@playwright/test';
import { env } from './utils/env';

export const STORAGE_STATE = '.auth/user.json';

/**
 * Tests tagged @single-attempt (e.g. a wrong-password login that counts toward account lockout)
 * are excluded from every normal run. Their project exists only when RUN_SINGLE_ATTEMPT=1,
 * which `npm run e2e:single-attempt` sets. That project never retries.
 */
const SINGLE_ATTEMPT = /@single-attempt/;
const runSingleAttempt = process.env.RUN_SINGLE_ATTEMPT === '1';

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['html', { open: 'never' }], ['./reporters/summary-reporter.ts']],
  use: {
    baseURL: env.BASE_URL,
    // Keep evidence of intermittent failures (e.g. the setup login): trace and screenshot on failure.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'unit',
      testDir: './tests/unit',
    },
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        storageState: STORAGE_STATE,
      },
      testIgnore: /unit\//,
      grepInvert: SINGLE_ATTEMPT,
      dependencies: ['setup'],
    },
    ...(runSingleAttempt
      ? [
          {
            name: 'single-attempt',
            use: {
              ...devices['Desktop Chrome'],
              storageState: STORAGE_STATE,
            },
            testIgnore: /unit\//,
            grep: SINGLE_ATTEMPT,
            retries: 0,
            dependencies: ['setup'],
          },
        ]
      : []),
  ],
});
