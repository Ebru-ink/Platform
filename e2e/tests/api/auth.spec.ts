import { request } from '@playwright/test';
import { Session } from '../../lib/api.ts';
import { API_URL, APP_URL, freshEmail } from '../../lib/env.ts';
import { body, expect, test } from '../fixtures.ts';

test.describe('signing in with an emailed code', () => {
  test('an invited person signs in with the code from their email, and the code works once', async ({ kit }) => {
    const email = freshEmail('signin');
    await kit.makeUser(email, 'Salma Fathy');
    const api = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: APP_URL } });
    const since = Date.now();
    expect((await api.post('/v1/platform/auth/code', { data: { email } })).status()).toBe(202);
    const letter = await kit.letter(email, since, /\b\d{6,10}\b/);
    expect(letter.subject.length).toBeGreaterThan(3);
    const code = /\b(\d{6,10})\b/.exec(letter.text)![1];

    const wrong = await api.post('/v1/platform/auth/verify', { data: { email, code: code === '000000' ? '111111' : '000000' } });
    expect(wrong.status()).toBeGreaterThanOrEqual(400);

    expect((await api.post('/v1/platform/auth/verify', { data: { email, code } })).status()).toBeLessThan(300);
    const me = await body<{ email: string; name: string; labels: string[] }>(await api.get('/v1/platform/auth/account'));
    expect(me).toMatchObject({ email, name: 'Salma Fathy' });
    expect(me.labels).toContain('invited');

    const again = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: APP_URL } });
    expect((await again.post('/v1/platform/auth/verify', { data: { email, code } })).status(), 'a used code').toBeGreaterThanOrEqual(400);
    await again.dispose();

    expect((await api.post('/v1/platform/auth/refresh')).status()).toBeLessThan(300);
    expect((await api.get('/v1/platform/auth/account')).status()).toBe(200);
    expect((await api.post('/v1/platform/auth/logout')).status()).toBeLessThan(300);
    expect((await api.get('/v1/platform/auth/account')).status()).toBe(401);
    await api.dispose();
  });

  test('someone who was not invited gets the same answer and no code', async ({ kit }) => {
    const email = freshEmail('stranger');
    const api = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: APP_URL } });
    const since = Date.now();
    expect((await api.post('/v1/platform/auth/code', { data: { email } })).status()).toBe(202);
    await expect(kit.letter(email, since, undefined, 12_000)).rejects.toThrow(/no letter/);
    expect((await api.post('/v1/platform/auth/code', { data: { email: 'not an email' } })).status()).toBe(422);
    await api.dispose();
  });
});

test.describe('signing in with Google', () => {
  test('starts at Google with a one-time key kept in a secure cookie, and the app’s way is refused to a browser', async () => {
    const web = await request.newContext({ baseURL: API_URL, maxRedirects: 0 });
    const started = await web.get('/v1/platform/auth/google');
    expect(started.status()).toBe(303);
    const to = new URL(started.headers()['location'] ?? '');
    expect(to.searchParams.get('code_challenge')?.length ?? 0).toBeGreaterThan(20);
    expect(to.searchParams.get('state')?.length ?? 0).toBeGreaterThan(10);
    const cookie = started.headersArray().find((h) => h.name.toLowerCase() === 'set-cookie' && h.value.startsWith('__Host-ebru-pkce='))?.value ?? '';
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);

    //the native apps' start answers only a request with no browser origin
    const fromPage = await web.get('/v1/platform/auth/google?client=native&challenge=' + 'a'.repeat(43) + '&redirect=ebru://auth-callback', { headers: { Origin: APP_URL } });
    expect(fromPage.status()).toBe(403);
    await web.dispose();
  });
});

test.describe('the account', () => {
  test('keeps a name and the preferences it is given, and refuses a picture that does not exist', async ({ kit }) => {
    const email = freshEmail('prefs');
    await kit.makeUser(email, 'Karim Mostafa');
    const s = await Session.signIn(kit, email);
    const save = (data: unknown) => s.call('PATCH', '/v1/platform/auth/account', data);
    expect((await save({ name: '  Karim   Mostafa  ', prefs: { lang: 'ar' } })).status()).toBe(200);
    expect((await save({ prefs: { portrait: 7 } })).status()).toBe(200);
    const me = await s.account();
    expect(me.name).toBe('Karim Mostafa');
    expect(me.prefs).toMatchObject({ lang: 'ar', portrait: 7 });
    expect((await save({ prefs: { portrait: 13 } })).status()).toBe(422);
    expect((await save({ prefs: { portrait: 2.5 } })).status()).toBe(422);
    expect((await save({ name: '' })).status()).toBe(422);
    expect((await s.account()).prefs).toMatchObject({ lang: 'ar', portrait: 7 });
    await s.dispose();
  });
});
