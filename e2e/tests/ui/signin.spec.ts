import { freshEmail } from '../../lib/env.ts';
import { expect, test } from '../fixtures.ts';
import { APP_URL, fitsTheScreen, watchErrors } from './ui.ts';

test.describe('signing in', () => {
  test('a new teammate signs in with the emailed code, says who they are and picks their own picture', async ({ page, kit }) => {
    const errors = watchErrors(page);
    const email = freshEmail('ui');
    await kit.makeUser(email, 'Hana Said');
    await page.goto(APP_URL + '/');
    await expect(page.getByRole('heading', { name: 'Sign in to ebru' })).toBeVisible();
    await fitsTheScreen(page, 'the sign-in page');

    await page.getByLabel('Your email').fill(email);
    const since = Date.now();
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await expect(page.getByText(/you’ll get a sign-in code/)).toBeVisible();

    const code = await kit.code(email, since);
    await page.getByLabel('The code').fill(code);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    //the first sign-in asks who they are: no picture is chosen for anyone
    await expect(page.getByRole('heading', { name: 'How should your team know you?' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('radio', { name: 'My initials' })).toHaveAttribute('aria-checked', 'true');
    await fitsTheScreen(page, 'the first-sign-in page');
    await page.getByRole('radio', { name: 'Picture 4' }).click();
    await expect(page.getByRole('radio', { name: 'Picture 4' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'Save and continue' }).click();

    await expect(page.getByRole('heading', { name: 'Start your first project.' })).toBeVisible({ timeout: 30_000 });
    await fitsTheScreen(page, 'the empty projects page');
    expect(errors).toEqual([]);
  });

  test('a wrong code is refused in place, and the person can try again', async ({ page, kit }) => {
    const email = freshEmail('uiwrong');
    await kit.makeUser(email, 'Omnia Salah');
    await page.goto(APP_URL + '/');
    await page.getByLabel('Your email').fill(email);
    const since = Date.now();
    await page.getByRole('button', { name: 'Email me a code' }).click();
    const code = await kit.code(email, since);
    const wrong = code.replace(/\d$/, (d) => String((Number(d) + 1) % 10));
    await page.getByLabel('The code').fill(wrong);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert').first()).toBeVisible({ timeout: 20_000 });
    await page.getByLabel('The code').fill(code);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'How should your team know you?' })).toBeVisible({ timeout: 30_000 });
  });

  test('the sign-in page turns to Arabic and back, right to left, and still fits', async ({ page }) => {
    await page.goto(APP_URL + '/');
    await page.getByRole('button', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await fitsTheScreen(page, 'the Arabic sign-in page');
    await page.locator('.wl-lang').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });
});
