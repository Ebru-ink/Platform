import { defineConfig } from '@playwright/test';
import { shared } from './lib/settings.ts';

// ui suite run per device via ebru_device (spawned by lib/browsers.ts)
const name = process.env.EBRU_DEVICE ? `ui-${process.env.EBRU_DEVICE}` : 'ui';

export default defineConfig({
  ...shared(name),
  testDir: './tests/ui',
  workers: 1,
});
