import type { Page } from '@playwright/test';
import { account, statePath } from '../../lib/api.ts';
import { deviceAccount, deviceByKey } from '../../lib/devices.ts';
import { APP_URL } from '../../lib/env.ts';
import { expect } from '../fixtures.ts';

export { APP_URL, statePath };

//the student this device signs in as (prepare made one per device); nour when the ui tests run on their own
export const ME = process.env.EBRU_DEVICE ? deviceAccount(deviceByKey(process.env.EBRU_DEVICE)).key : 'nour';
export const myFirstName = () => account(ME).name.split(' ')[0];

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
