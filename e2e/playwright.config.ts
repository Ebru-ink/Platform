import { defineConfig } from '@playwright/test';
import { shared } from './lib/settings.ts';

// api e2e suite against prod with isolated test accounts
export default defineConfig({
  ...shared('api'),
  testDir: './tests/api',
  workers: 2,
});
