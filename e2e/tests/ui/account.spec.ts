import { NO_ADMIN, readRun, Session } from '../../lib/api.ts';
import { noisyPng } from '../../lib/png.ts';
import { APP_URL, expect, fitsTheScreen, ME, press, safariEngine, statePath, test, watchErrors } from './ui.ts';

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
    //the profile card has its own Save; the AI card under it has more ("Save the provider") and its own notes. its name
    //field is found in either language, since the page turns to Arabic halfway
    const profile = page.locator('form').filter({ has: page.getByRole('textbox', { name: /Your name|اسمك/ }) });
    await expect(profile).toBeVisible({ timeout: 20_000 });
    await fitsTheScreen(page, 'the settings page');
    await press(profile.getByRole('radio', { name: 'Picture 8' }));
    await press(profile.getByRole('button', { name: 'Save', exact: true }));
    await expect(profile.getByRole('status')).toHaveText('Saved.');

    await press(profile.getByRole('button', { name: 'العربية' }));
    await press(profile.getByRole('button', { name: 'Save', exact: true }));
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(profile.getByRole('status')).toHaveText(/^(Saved\.|تم الحفظ\.)$/);
    await fitsTheScreen(page, 'the Arabic settings page');
    await press(profile.getByRole('button', { name: 'English' }));
    await press(profile.getByRole('button', { name: /^(Save|حفظ)$/ }));
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    expect(errors).toEqual([]);
  });

  test('feedback with a screenshot says plainly when it did not send, and thanks only once it arrived', async ({ page }) => {
    const said = 'End-to-end test: the board loads well on this device.';
    const shot = noisyPng(256, 256);
    let tries = 0;
    let delivered: Buffer = Buffer.alloc(0);
    //the feedback travels through ebru's api to sentry; here the test answers in its place, so no report reaches the team
    await page.route('**/v1/platform/monitor', async (route) => {
      const cors = { 'Access-Control-Allow-Origin': APP_URL, 'Access-Control-Allow-Credentials': 'true' };
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': '*' } });
        return;
      }
      const envelope = route.request().postDataBuffer() ?? Buffer.alloc(0);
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
    await page.getByRole('textbox', { name: 'Your message' }).fill(said);
    await page.locator('input[type="file"]').setInputFiles({ name: 'board.png', mimeType: 'image/png', buffer: shot });
    await expect(page.getByText('board.png')).toBeVisible();
    //safari's engine sends sentry's reports past the test's stand-in, straight to the team's inbox, so there the test
    //stops before Send; sending is checked on the other engines
    if (safariEngine) {
      await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
      test.info().annotations.push({ type: 'not sent', description: 'Safari’s engine: Send is checked on the other engines' });
      return;
    }
    await press(page.getByRole('button', { name: 'Send', exact: true }));
    await expect(page.getByRole('alert').filter({ hasText: 'It did not send.' })).toBeVisible({ timeout: 30_000 });
    expect(tries, 'the test answered the first report').toBe(1);
    await expect(page.getByRole('heading', { name: 'Thank you. It reached us.' })).toHaveCount(0);

    //the message and the screenshot are still there, so trying again is one press
    await press(page.getByRole('button', { name: 'Send', exact: true }));
    await expect(page.getByRole('heading', { name: 'Thank you. It reached us.' })).toBeVisible({ timeout: 30_000 });
    expect(delivered.includes(said)).toBe(true);
    expect(delivered.length, 'the screenshot went with it').toBeGreaterThan(shot.length);
  });
});

test.describe('the admins’ page', () => {
  test.describe('for an admin', () => {
    test.skip(!readRun().admin, NO_ADMIN);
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
