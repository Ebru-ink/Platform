import { defineConfig } from '@playwright/test';
import { shared } from './lib/settings.ts';

//the real app in a browserstack browser; lib/browsers.ts runs this once per device with EBRU_DEVICE set, and the page
//fixture in tests/ui/ui.ts connects to that device
const name = process.env.EBRU_DEVICE ? `ui-${process.env.EBRU_DEVICE}` : 'ui';

export default defineConfig({
  ...shared(name),
  testDir: './tests/ui',
  workers: 1,
});
