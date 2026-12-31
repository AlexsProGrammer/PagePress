// Browser tests. They start their own API and admin, on a throwaway database.

import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const API_PORT = 3100;
const ADMIN_PORT = 5183;
const dataDir = mkdtempSync(join(tmpdir(), 'pagepress-e2e-'));

export default defineConfig({
  testDir: './e2e',
  // One database, so one test at a time
  workers: 1,
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${ADMIN_PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: {
    ...devices['Desktop Chrome'], viewport: { width: 1600, height: 900 },
    // `PLAYWRIGHT_CHANNEL=chrome` uses the installed Chrome instead of Playwright's download
    channel: process.env.PLAYWRIGHT_CHANNEL,
  } }],
  webServer: [
    {
      command: 'node e2e/serve-api.mjs',
      url: `http://localhost:${API_PORT}/pp-admin/api/auth/setup-status`,
      // `test` switches the rate limit off
      env: {
        NODE_ENV: 'test', PORT: String(API_PORT), DATABASE_URL: join(dataDir, 'e2e.db'),
        SETUP_TOKEN: 'e2e-setup-token',
        // The shop's Stripe is a mock in e2e/zz-shop.spec.ts. Honoured only with NODE_ENV=test
        SHOP_STRIPE_API_BASE: 'http://127.0.0.1:3199',
      },
    },
    {
      command: `pnpm --filter admin exec vite --port ${ADMIN_PORT} --strictPort`,
      url: `http://localhost:${ADMIN_PORT}/pp-admin/`,
      env: { API_PORT: String(API_PORT), CHOKIDAR_USEPOLLING: '1' },
    },
  ],
});
