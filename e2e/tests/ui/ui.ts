import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { devices, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { account, statePath } from '../../lib/api.ts';
import { deviceAccount, deviceByKey, type Device } from '../../lib/devices.ts';
import { APP_URL, RUN, secret } from '../../lib/env.ts';
import { test as base, expect } from '../fixtures.ts';

export { APP_URL, expect, statePath };

const device = process.env.EBRU_DEVICE ? deviceByKey(process.env.EBRU_DEVICE) : null;
const playwrightVersion = (createRequire(import.meta.url)('@playwright/test/package.json') as { version: string }).version;

//the student this device signs in as (prepare made one per device); nour when the ui tests run on their own
export const ME = device ? deviceAccount(device).key : 'nour';
export const myFirstName = () => account(ME).name.split(' ')[0];

//playwright connects straight to browserstack: no sdk, nothing downloaded or run on the ci machine
function endpoint(d: Device, name: string): string {
  const caps = {
    ...d.caps,
    project: 'ebru',
    build: `ebru-e2e ${process.env.EBRU_SUITE ?? 'local'} ${RUN}`,
    name,
    'browserstack.username': secret('BROWSERSTACK_USERNAME'),
    'browserstack.accessKey': secret('BROWSERSTACK_ACCESS_KEY'),
    'client.playwrightVersion': playwrightVersion,
    'browserstack.networkLogs': 'true',
    'browserstack.console': 'errors',
  };
  return `wss://cdp.browserstack.com/playwright?caps=${encodeURIComponent(JSON.stringify(caps))}`;
}

//a failed connection names its address, which carries the access key; the error keeps only what went wrong
async function quietly<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    const key = process.env.BROWSERSTACK_ACCESS_KEY ?? '';
    const said = String((e as Error).message ?? e).split('\n')[0].replace(/wss:\/\/\S+/g, 'wss://cdp.browserstack.com/playwright');
    throw new Error(`browserstack: ${key ? said.replaceAll(key, '…') : said}`);
  }
}

async function markSession(page: Page, failed: string[]) {
  const status = failed.length ? 'failed' : 'passed';
  const reason = failed.length ? `failed: ${failed.join('; ')}`.slice(0, 250) : 'all passed';
  await page.evaluate(() => {}, `browserstack_executor: ${JSON.stringify({ action: 'setSessionStatus', arguments: { status, reason } })}`).catch(() => {});
}

function contextFor(d: Device, storageState: BrowserContextOptions['storageState']): BrowserContextOptions {
  if (d.emulate) {
    const { defaultBrowserType: _engine, ...phone } = devices[d.emulate];
    return { ...phone, locale: 'en-GB', storageState };
  }
  return { viewport: d.viewport, locale: 'en-GB', storageState };
}

const failedHere: string[] = [];

export const test = base.extend<object, { remoteBrowser: Browser | null }>({
  //a computer's browser is one browserstack session for the device's run; each test gets a fresh context in it
  remoteBrowser: [
    async ({ playwright }, use) => {
      if (!device || device.kind !== 'desktop') {
        await use(null);
        return;
      }
      const browser = await quietly(playwright.chromium.connect(endpoint(device, `${device.label} · ${RUN}`), { timeout: 180_000 }));
      await use(browser);
      const last = await browser.newContext().then((c) => c.newPage()).catch(() => null);
      if (last) await markSession(last, failedHere);
      await browser.close().catch(() => {});
    },
    { scope: 'worker' },
  ],

  //starting a real phone's session can take minutes; that wait has its own clock, not the test's
  page: [async ({ remoteBrowser, playwright, storageState }, use, testInfo) => {
    const done = () => {
      if (testInfo.status !== testInfo.expectedStatus) failedHere.push(testInfo.title);
    };
    if (!device) {
      //on its own, the suite drives a local chromium
      const browser = await playwright.chromium.launch();
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB', storageState });
      await use(await context.newPage());
      await browser.close();
      return;
    }
    if (device.kind === 'desktop') {
      const context = await remoteBrowser!.newContext(contextFor(device, storageState));
      await use(await context.newPage());
      done();
      await context.close().catch(() => {});
      return;
    }
    //a real phone is its own session per test, its chrome started clean and given the student's sign-in
    const phone = await quietly(playwright._android.connect(endpoint(device, `${testInfo.title} · ${device.label}`), { timeout: 300_000 }));
    await phone.shell('am force-stop com.android.chrome');
    const context = await phone.launchBrowser({ locale: 'en-GB' });
    if (typeof storageState === 'string') {
      const saved = JSON.parse(readFileSync(storageState, 'utf8')) as { cookies: Parameters<typeof context.addCookies>[0] };
      await context.addCookies(saved.cookies);
    }
    const page = context.pages()[0] ?? (await context.newPage());
    await use(page);
    await markSession(page, testInfo.status !== testInfo.expectedStatus ? [testInfo.title] : []);
    await context.close().catch(() => {});
    await phone.close().catch(() => {});
  }, { scope: 'test', timeout: 360_000 }],
});

/**
 * Presses a control. On a real phone chrome's address bar slides away while the page scrolls, which moves the page
 * under a pointer aimed a moment earlier, so there the control is brought into view, checked visible and enabled, and
 * given its own click.
 */
export async function press(target: Locator) {
  if (device?.kind !== 'android') {
    await target.click();
    return;
  }
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeVisible();
  await expect(target).toBeEnabled();
  await target.dispatchEvent('click');
}

/** Errors the page throws while a test runs; a test ends by checking there were none. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** The page fits its screen: nothing sticks out sideways (2 px of rounding allowed). */
export async function fitsTheScreen(page: Page, where: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, `${where} is wider than the screen`).toBeLessThanOrEqual(2);
}

/** Whether this browser draws the phone layout (the rail becomes a bar at the bottom). */
export async function isPhone(page: Page) {
  return (await page.evaluate(() => window.innerWidth)) < 760;
}

/** Opens a project room by its address, as a link or a reload would. */
export async function openRoom(page: Page, project: string, room = '') {
  await page.goto(`${APP_URL}/#/p/${project}${room ? '/' + room : ''}`);
}

/** Waits until a screen has loaded: the round loader is drawn while it loads and gone once it has what it needs. */
export async function loaded(page: Page) {
  await expect(page.locator('main#main')).toBeVisible();
  await expect(page.locator('div.progress[role="progressbar"]')).toHaveCount(0, { timeout: 30_000 });
}
