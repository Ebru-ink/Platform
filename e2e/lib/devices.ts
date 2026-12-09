import { TEST_DOMAIN } from './env.ts';

//the computers and phones the app is checked on; each one runs the ui tests as its own student
export interface Device {
  key: string;
  label: string;
  person: string;
  //real phones and tablets draw at their own size; desktop browsers get a common laptop window
  viewport: { width: number; height: number } | null;
  platform: Record<string, string>;
}

const laptop = { width: 1440, height: 900 };

export const DEVICES: Device[] = [
  { key: 'win-chrome', label: 'Windows 11, Chrome', person: 'Salma Fathy', viewport: laptop, platform: { os: 'Windows', osVersion: '11', browserName: 'chrome', browserVersion: 'latest' } },
  { key: 'win-edge', label: 'Windows 11, Edge', person: 'Karim Adel', viewport: laptop, platform: { os: 'Windows', osVersion: '11', browserName: 'edge', browserVersion: 'latest' } },
  { key: 'win-firefox', label: 'Windows 10, Firefox', person: 'Hoda Mansour', viewport: laptop, platform: { os: 'Windows', osVersion: '10', browserName: 'playwright-firefox', browserVersion: 'latest' } },
  { key: 'mac-webkit', label: 'macOS Sequoia, Safari’s engine', person: 'Tarek Nabil', viewport: laptop, platform: { os: 'OS X', osVersion: 'Sequoia', browserName: 'playwright-webkit', browserVersion: 'latest' } },
  { key: 'mac-chrome', label: 'macOS Sonoma, Chrome', person: 'Mariam Saad', viewport: { width: 1280, height: 800 }, platform: { os: 'OS X', osVersion: 'Sonoma', browserName: 'chrome', browserVersion: 'latest' } },
  { key: 'galaxy-s24', label: 'Samsung Galaxy S24, Chrome', person: 'Ahmed Fouad', viewport: null, platform: { deviceName: 'Samsung Galaxy S24', osVersion: '14.0', browserName: 'chrome' } },
  { key: 'pixel-8', label: 'Google Pixel 8, Chrome', person: 'Yara Hesham', viewport: null, platform: { deviceName: 'Google Pixel 8', osVersion: '14.0', browserName: 'chrome' } },
  { key: 'galaxy-m32', label: 'Samsung Galaxy M32 (Android 11), Chrome', person: 'Mostafa Gamal', viewport: null, platform: { deviceName: 'Samsung Galaxy M32', osVersion: '11.0', browserName: 'chrome' } },
  { key: 'galaxy-tab-s9', label: 'Samsung Galaxy Tab S9, Chrome', person: 'Dina Lotfy', viewport: null, platform: { deviceName: 'Samsung Galaxy Tab S9', osVersion: '13.0', browserName: 'chrome' } },
  { key: 'iphone-16', label: 'iPhone 16 (iOS 18), Safari', person: 'Sherif Wael', viewport: null, platform: { deviceName: 'iPhone 16', osVersion: '18', browserName: 'safari' } },
];

//the pilot checks the tests themselves on one computer and one phone
export const PILOT = ['win-chrome', 'galaxy-s24'];

/** The devices a run uses: the ones named, or the pilot's two, or all of them. */
export function pickDevices(named: string | undefined, suite: string): Device[] {
  const keys = (named ?? '').split(/[\s,]+/).filter(Boolean);
  const chosen = keys.length ? keys : suite === 'pilot' ? PILOT : DEVICES.map((d) => d.key);
  const unknown = chosen.filter((k) => !DEVICES.some((d) => d.key === k));
  if (unknown.length) throw new Error(`unknown devices: ${unknown.join(', ')} (known: ${DEVICES.map((d) => d.key).join(', ')})`);
  return DEVICES.filter((d) => chosen.includes(d.key));
}

export function deviceByKey(key: string): Device {
  const device = DEVICES.find((d) => d.key === key);
  if (!device) throw new Error(`unknown device ${key}`);
  return device;
}

/** The student a device signs in as. */
export const deviceAccount = (d: Device) => ({ key: `ui-${d.key}`, email: `e2e-ui-${d.key}@${TEST_DOMAIN}`, name: d.person });
