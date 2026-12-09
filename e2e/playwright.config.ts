import { defineConfig } from '@playwright/test';
import { shared } from './lib/settings.ts';

//every feature through the real api, from the ci machine, against production with test accounts only (see PLAN.md)
export default defineConfig({
  ...shared('api'),
  testDir: './tests/api',
  workers: 2,
});
