import { TEST_DOMAIN } from './env.ts';

//the computers and phones the app is checked on; each one runs the ui tests as its own student. caps are browserstack's
//own capability names; a phone draws at its real size, a computer gets a common laptop window
export interface Device {
  key: string;
  label: string;
  person: string;
  kind: 'desktop' | 'android';
  caps: Record<string, string>;
  viewport?: { width: number; height: number };
  //a playwright device whose size, touch and user agent a desktop engine takes on
  emulate?: string;
}

const laptop = { width: 1440, height: 900 };

export const DEVICES: Device[] = [
  { key: 'win-chrome', label: 'Windows 11, Chrome', person: 'Salma Fathy', kind: 'desktop', viewport: laptop, caps: { browser: 'chrome', browser_version: 'latest', os: 'Windows', os_version: '11' } },
  { key: 'win-edge', label: 'Windows 11, Edge', person: 'Karim Adel', kind: 'desktop', viewport: laptop, caps: { browser: 'edge', browser_version: 'latest', os: 'Windows', os_version: '11' } },
  { key: 'win-firefox', label: 'Windows 10, Firefox', person: 'Hoda Mansour', kind: 'desktop', viewport: laptop, caps: { browser: 'playwright-firefox', os: 'Windows', os_version: '10' } },
  { key: 'mac-webkit', label: 'macOS Sequoia, Safari’s engine', person: 'Tarek Nabil', kind: 'desktop', viewport: laptop, caps: { browser: 'playwright-webkit', os: 'OS X', os_version: 'Sequoia' } },
  { key: 'mac-chrome', label: 'macOS Sonoma, Chrome', person: 'Mariam Saad', kind: 'desktop', viewport: { width: 1280, height: 800 }, caps: { browser: 'chrome', browser_version: 'latest', os: 'OS X', os_version: 'Sonoma' } },
  { key: 'iphone-webkit', label: 'iPhone 15 size, Safari’s engine', person: 'Sherif Wael', kind: 'desktop', emulate: 'iPhone 15', caps: { browser: 'playwright-webkit', os: 'OS X', os_version: 'Sequoia' } },
  { key: 'galaxy-s24', label: 'Samsung Galaxy S24, Chrome', person: 'Ahmed Fouad', kind: 'android', caps: { browser: 'chrome', deviceName: 'Samsung Galaxy S24', osVersion: '14.0', realMobile: 'true' } },
  { key: 'pixel-8', label: 'Google Pixel 8, Chrome', person: 'Yara Hesham', kind: 'android', caps: { browser: 'chrome', deviceName: 'Google Pixel 8', osVersion: '14.0', realMobile: 'true' } },
  { key: 'galaxy-m32', label: 'Samsung Galaxy M32 (Android 11), Chrome', person: 'Mostafa Gamal', kind: 'android', caps: { browser: 'chrome', deviceName: 'Samsung Galaxy M32', osVersion: '11.0', realMobile: 'true' } },
  { key: 'galaxy-tab-s9', label: 'Samsung Galaxy Tab S9, Chrome', person: 'Dina Lotfy', kind: 'android', caps: { browser: 'chrome', deviceName: 'Samsung Galaxy Tab S9', osVersion: '13.0', realMobile: 'true' } },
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
