import { request } from '@playwright/test';
import { APP_URL, SITE_URL } from '../../lib/env.ts';
import { expect, test } from '../fixtures.ts';

test.describe('the public website and the app’s page', () => {
  test('every page of ebru.ink answers, old links move, and a missing page says so', async () => {
    const site = await request.newContext({ baseURL: SITE_URL, maxRedirects: 0 });
    for (const path of ['/', '/request-access', '/download', '/survey', '/privacy', '/terms', '/delete-account']) {
      expect((await site.get(path)).status(), path).toBe(200);
    }
    const old = await site.get('/privacy.html');
    expect([301, 308]).toContain(old.status());
    expect((await site.get('/no-such-page-' + Date.now())).status()).toBe(404);
    await site.dispose();
  });

  test('the app’s page is served with its security rules and long-cached files', async () => {
    const app = await request.newContext({ baseURL: APP_URL });
    const page = await app.get('/');
    expect(page.status()).toBe(200);
    const html = await page.text();
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
    for (const origin of ['https://api.ebru.ink', 'https://api.rapidfile.cc', 'https://cdn.rapidfile.cc']) expect(csp).toContain(origin);
    //the page names its files relative to itself (./assets/…)
    const script = /src="\.?(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(script, 'the page names its script').toBeTruthy();
    const asset = await app.get(script!);
    expect(asset.status()).toBe(200);
    expect(asset.headers()['cache-control'] ?? '').toMatch(/max-age=\d{5,}|immutable/);
    await app.dispose();
  });
});
