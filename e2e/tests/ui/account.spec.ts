import { Session } from '../../lib/api.ts';
import { expect, test } from '../fixtures.ts';
import { APP_URL, ME, fitsTheScreen, statePath, watchErrors } from './ui.ts';

test.describe('a person’s own pages', () => {
  test.use({ storageState: statePath(ME) });

  //whatever happened, the student is left in english for the next test on this device
  test.afterEach(async () => {
    const me = await Session.saved(ME);
    await me.call('PATCH', '/v1/platform/auth/account', { prefs: { lang: 'en' } });
    await me.dispose();
  });

  test('settings change the picture and the language, and say when it is saved', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(APP_URL + '/#/settings');
    await expect(page.getByRole('textbox', { name: 'Your name' })).toBeVisible({ timeout: 20_000 });
    await fitsTheScreen(page, 'the settings page');
    await page.getByRole('radio', { name: 'Picture 8' }).click();
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect(page.getByText('Saved.').first()).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: 'العربية' }).click();
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl', { timeout: 20_000 });
    await fitsTheScreen(page, 'the Arabic settings page');
    await page.getByRole('button', { name: 'English' }).click();
    await page.getByRole('button', { name: /^(Save|حفظ)$/ }).first().click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr', { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test('feedback says plainly when it did not send, and thanks only once it arrived', async ({ page }) => {
    let tries = 0;
    let delivered = '';
    //the feedback travels through ebru's api to sentry; here the test stands in for it, so no report reaches the team
    await page.route('**/v1/platform/monitor', async (route) => {
      const cors = { 'Access-Control-Allow-Origin': APP_URL, 'Access-Control-Allow-Credentials': 'true' };
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': '*' } });
        return;
      }
      const envelope = route.request().postData() ?? '';
      if (!envelope.includes('"type":"feedback"')) {
        await route.fulfill({ status: 200, body: '{}', headers: cors });
        return;
      }
      tries++;
      if (tries === 1) {
        await route.fulfill({ status: 503, body: '{}', headers: cors });
        return;
      }
      delivered = envelope;
      await route.fulfill({ status: 200, body: '{}', headers: { ...cors, 'Content-Type': 'application/json' } });
    });
    await page.goto(APP_URL + '/#/feedback');
    await expect(page.getByRole('heading', { name: 'Tell us what happened' })).toBeVisible({ timeout: 20_000 });
    await fitsTheScreen(page, 'the feedback page');
    await page.getByRole('textbox', { name: 'Your message' }).fill('End-to-end test: the board loads well on this device.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'It did not send.' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'Thank you. It reached us.' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('heading', { name: 'Thank you. It reached us.' })).toBeVisible({ timeout: 30_000 });
    expect(delivered).toContain('End-to-end test: the board loads well on this device.');
  });
});

test.describe('the admins’ page', () => {
  test.describe('for an admin', () => {
    test.use({ storageState: statePath('admin') });
    test('shows the requests and the people', async ({ page }) => {
      await page.goto(APP_URL + '/#/admin');
      await expect(page.getByRole('heading', { name: 'Running ebru' })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('searchbox').first()).toBeVisible();
      await fitsTheScreen(page, 'the admins’ page');
    });
  });
  test.describe('for anyone else', () => {
    test.use({ storageState: statePath(ME) });
    test('says plainly the page is not theirs', async ({ page }) => {
      await page.goto(APP_URL + '/#/admin');
      await expect(page.getByRole('heading', { name: 'This page is for ebru’s admins.' })).toBeVisible({ timeout: 20_000 });
    });
  });
});
