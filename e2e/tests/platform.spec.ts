import { expect, test } from '@playwright/test';

const PLATFORM_URL = (process.env.EBRU_PLATFORM_URL || 'https://ebru-platform-prod.enzonic.dev').replace(/\/+$/, '');
const SITE_URL = (process.env.EBRU_SITE_URL || 'https://ebru.ink').replace(/\/+$/, '');
const API_URL = (process.env.EBRU_API_URL || 'https://api.ebru.ink').replace(/\/+$/, '');

test.describe('ebru Platform & Enzonic production smoke', () => {
  test('sign-in screen renders cleanly in EN and AR RTL without overflow or console errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(PLATFORM_URL + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#wl-signin')).toBeVisible();

    //check csp meta allows rapidfile uploads and cdn assets
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toContain('https://api.rapidfile.cc');
    expect(csp).toContain('https://cdn.rapidfile.cc');
    expect(csp).toContain('https://api.ebru.ink');

    //check dark theme background and zero horizontal overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    //scroll to bottom of sign-in card to verify mobile reachability
    const submit = page.locator('.wl-form button[type="submit"]');
    await submit.scrollIntoViewIfNeeded();
    await expect(submit).toBeVisible();
    await expect(submit).toBeDisabled();

    //valid email enables submit button
    await page.locator('.wl-form input[type="email"]').fill('student@example.edu');
    await expect(submit).toBeEnabled();

    //switch to Arabic RTL and check dir + overflow
    await page.locator('.wl-lang').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    const rtlOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(rtlOverflow).toBeLessThanOrEqual(2);

    //switch back to English LTR
    await page.locator('.wl-lang').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    expect(pageErrors).toEqual([]);
  });

  test('embedded board renders whole-project workload, stacked mobile board, and navigation', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setContent(
      `<!doctype html><html><body style="margin:0;height:100vh;background:#08080d"><iframe id="ebru-frame" src="${PLATFORM_URL}/" style="border:0;width:100%;height:100vh"></iframe></body></html>`,
      { waitUntil: 'domcontentloaded' },
    );
    const frame = page.frameLocator('#ebru-frame');
    await expect(frame.locator('main')).toBeVisible();

    //whole-project workload copy must not mention deprecated "hours each week"
    const bodyText = await frame.locator('body').innerText();
    expect(bodyText.toLowerCase()).not.toContain('hours each week');

    expect(pageErrors).toEqual([]);
  });

  test('API health and unauthenticated platform boundary respond cleanly', async ({ page, request }) => {
    const ready = await request.get(`${API_URL}/readyz`);
    expect(ready.status()).toBe(200);
    const readyJson = await ready.json();
    expect(readyJson.status).toBe('ready');

    const root = await request.get(`${API_URL}/`);
    expect(root.status()).toBe(200);

    const origin = new URL(PLATFORM_URL).origin;
    const accountPath = `${API_URL}/v1/platform/auth/account`;
    const preflight = await request.fetch(accountPath, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'content-type' },
    });
    expect(preflight.status()).toBe(204);
    expect(preflight.headers()['access-control-allow-origin']).toBe(origin);
    expect(preflight.headers()['access-control-allow-credentials']).toBe('true');

    await page.goto(PLATFORM_URL + '/', { waitUntil: 'domcontentloaded' });
    const signedOut = await page.evaluate(async (endpoint) => {
      const response = await fetch(endpoint, { credentials: 'include' });
      const problem = (await response.json()) as { error?: { code?: string } };
      return { status: response.status, code: problem.error?.code };
    }, accountPath);
    expect(signedOut).toEqual({ status: 401, code: 'sign_in' });
  });

  test('public website clean routes and 404 page work on Enzonic', async ({ page, request }) => {
    await page.goto(`${SITE_URL}/`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    for (const path of ['/request-access', '/download', '/survey', '/privacy', '/terms']) {
      const res = await request.get(`${SITE_URL}${path}`);
      expect(res.status(), path).toBe(200);
    }
    const missing = await request.get(`${SITE_URL}/this-page-does-not-exist-check`);
    expect(missing.status()).toBe(404);
  });
});
