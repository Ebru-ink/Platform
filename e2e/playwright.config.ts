import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.EBRU_PLATFORM_URL || 'https://ebru-platform-prod.enzonic.dev',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
