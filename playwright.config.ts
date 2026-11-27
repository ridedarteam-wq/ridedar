import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests drive the real system (React app + Express API + SQLite) in Google Chrome.
 * Run: npm run e2e   (starts its own dev server on port 5199 with a separate test database)
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5199',
    channel: 'chrome',
    headless: true,
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  webServer: {
    // Blank Mapbox token: deterministic, and exercises the "token missing" state.
    // Separate database + test-only reset endpoint (never enabled outside tests).
    command: 'npx vite --port 5199 --strictPort',
    env: {
      VITE_MAPBOX_ACCESS_TOKEN: '',
      RIDEDAR_DATABASE_PATH: 'server/data/e2e.sqlite',
      RIDEDAR_ALLOW_TEST_RESET: 'true',
      RIDEDAR_EVALUATION_MODE: 'true',
      RIDEDAR_SAMPLE_DATA: 'true',
    },
    url: 'http://localhost:5199',
    reuseExistingServer: false,
    timeout: 90_000,
  },
});
