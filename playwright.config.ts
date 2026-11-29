import { defineConfig, devices } from '@playwright/test';
import { BASE_A } from './support/env.ts';

// Local only: CHROMIUM_PATH=/usr/bin/chromium uses the system browser when Playwright's own
// Chromium cannot be downloaded. CI never sets it.
const executablePath = process.env.CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0, // a flaky test should show up as a failure, not be hidden by a retry
  workers: process.env.CI ? 2 : 4,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL: BASE_A,
    locale: 'es-PA',
    timezoneId: 'America/Panama',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath },
  },
  projects: [
    { name: 'api', testDir: './tests/api' },
    { name: 'desktop-chromium', testDir: './tests/e2e', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'mobile-chromium', testDir: './tests/e2e', use: { ...devices['Pixel 7'], launchOptions: { executablePath } } },
    // Runs last and fails if a server wrote an error that no test declared as expected.
    { name: 'server-log', testDir: './tests/log', dependencies: ['api', 'desktop-chromium', 'mobile-chromium'] },
  ],
  webServer: {
    command: 'node --disable-warning=ExperimentalWarning scripts/start-app.ts',
    url: `${BASE_A}/api/salud`,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
