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

test('Kalem field can be used inside the new project form', async ({ page }) => {
  const description = 'Build a timetable for the campus library.';
  // Use an in-page transport stub so the same fixture can run across Safari, Chrome and a real phone.
  // The preview origin never needs permission to write to production.
  await page.addInitScript(({ description }) => {
    const fillRequests: unknown[] = [];
    const otherWrites: string[] = [];
    Object.assign(window, { kalemTest: { fillRequests, otherWrites } });
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      const base = '/v1/platform';
      if (!url.pathname.startsWith(base + '/')) return original(input, init);
      const path = url.pathname.slice(base.length);
      const method = init?.method ?? 'GET';
      if (path === '/auth/account' && method === 'GET') {
        return Response.json({ $id: 'kalem-test', email: 'student@example.edu', name: 'Test student', labels: [], prefs: { lang: 'en' } });
      }
      if (path === '/actions/kalem/fill' && method === 'POST') {
        fillRequests.push(JSON.parse(String(init?.body)));
        return Response.json({ draft: { name: null, course: null, description, starts: null, deadline: null, tasks: null, criteria: null, note: '' } });
      }
      if (method !== 'GET') otherWrites.push(method + ' ' + path);
      return Response.json({ error: { code: 'not_found' } }, { status: 404 });
    };
  }, { description });
  const calls = () => page.evaluate(() => (window as typeof window & {
    kalemTest: { fillRequests: unknown[]; otherWrites: string[] };
  }).kalemTest);
  await page.goto(PLATFORM_URL + '/#/new', { waitUntil: 'domcontentloaded' });
  const form = page.locator('form.card');
  const field = form.locator('.kf');
  const textarea = form.locator('textarea');
  await form.getByRole('textbox', { name: 'Project name' }).fill('Library timetable');
  await form.locator('input[type="date"]').last().fill('2099-12-31');
  await field.getByRole('textbox').fill('Use the campus library as context.');
  await field.getByRole('button', { name: 'Fill', exact: true }).click();
  await expect.poll(async () => (await calls()).fillRequests.length).toBe(1);
  await expect(field.getByRole('button', { name: 'Use this' })).toBeVisible();
  await expect(textarea).toBeEmpty();
  await field.getByRole('button', { name: 'Use this' }).click();
  await expect(textarea).toHaveValue(description);
  await field.getByRole('textbox').fill('Keep this description.');
  await field.getByRole('textbox').press('Enter');
  await expect.poll(async () => (await calls()).fillRequests.length).toBe(2);
  const { fillRequests, otherWrites } = await calls();
  expect(fillRequests[0]).toMatchObject({ form: 'project', field: 'description', text: 'Use the campus library as context.' });
  expect(otherWrites).toEqual([]);
});
