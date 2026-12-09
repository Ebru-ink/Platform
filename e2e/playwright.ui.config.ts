import { defineConfig } from '@playwright/test';
import { deviceByKey } from './lib/devices.ts';
import { shared } from './lib/settings.ts';

//the real app in a browserstack browser; lib/browsers.ts runs this once per device with EBRU_DEVICE set
const device = process.env.EBRU_DEVICE ? deviceByKey(process.env.EBRU_DEVICE) : null;
const base = shared(device ? `ui-${device.key}` : 'ui');

export default defineConfig({
  ...base,
  testDir: './tests/ui',
  workers: 1,
  use: { ...base.use, viewport: device ? device.viewport : { width: 1440, height: 900 } },
});
