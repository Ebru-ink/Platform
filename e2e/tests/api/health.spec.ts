import { request } from '@playwright/test';
import { API_URL, APP_URL, SIM_URL } from '../../lib/env.ts';
import { expect, test } from '../fixtures.ts';

test.describe('the API at the edge', () => {
  test('is alive and ready, and says so without a session', async () => {
    const api = await request.newContext({ baseURL: API_URL });
    for (const path of ['/', '/healthz']) expect((await api.get(path)).status(), path).toBe(200);
    const ready = await api.get('/readyz');
    expect(ready.status()).toBe(200);
    expect(await ready.json()).toEqual({ status: 'ready' });
    await api.dispose();
  });

  test('answers only ebru’s own pages across origins', async () => {
    const api = await request.newContext({ baseURL: API_URL });
    const allowed = await api.fetch('/v1/platform/auth/account', {
      method: 'OPTIONS',
      headers: { Origin: APP_URL, 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'content-type' },
    });
    expect(allowed.status()).toBe(204);
    expect(allowed.headers()['access-control-allow-origin']).toBe(APP_URL);
    expect(allowed.headers()['access-control-allow-credentials']).toBe('true');
    expect(allowed.headers()['access-control-allow-headers']).toContain('sentry-trace');

    const foreign = await api.get('/v1/platform/auth/account', { headers: { Origin: 'https://example.com' } });
    expect(foreign.status()).toBe(403);
    await api.dispose();
  });

  test('asks for a sign-in, and knows no unknown page', async () => {
    const api = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: APP_URL } });
    const account = await api.get('/v1/platform/auth/account');
    expect(account.status()).toBe(401);
    expect((await account.json()).error.code).toBe('sign_in');
    const action = await api.post('/v1/platform/actions/projects/projects', { data: { name: 'x' } });
    expect(action.status()).toBe(401);
    expect((await api.get('/v1/platform/nothing-here')).status()).toBe(404);
    await api.dispose();
  });

  test('passes the web’s error reports to Sentry, and only for ebru’s projects', async () => {
    const api = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: APP_URL } });
    const now = new Date();
    const envelope = (dsn: string) =>
      `{"dsn":"${dsn}","sent_at":"${now.toISOString()}"}\n{"type":"client_report"}\n{"timestamp":${Math.floor(now.getTime() / 1000)},"discarded_events":[]}\n`;
    const ours = await api.post('/v1/platform/monitor', {
      data: envelope('https://51ba12216c0cd1d56689ac2b1beb5fbe@o4512516857069568.ingest.de.sentry.io/4512522741153872'),
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    });
    expect(ours.status()).toBe(200);
    const foreign = await api.post('/v1/platform/monitor', { data: envelope('https://abc@o1.ingest.sentry.io/1'), headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
    expect(foreign.status()).toBe(400);
    await api.dispose();
  });

  test('keeps the test routes shut without the run’s key', async () => {
    const api = await request.newContext({ baseURL: API_URL });
    expect((await api.get('/v1/e2e/users')).status()).toBe(404);
    expect((await api.get('/v1/e2e/mail?to=e2e-1@7210533.xyz', { headers: { Authorization: 'Bearer ' + 'x'.repeat(40) } })).status()).toBe(404);
    await api.dispose();
    const sim = await request.newContext({ baseURL: SIM_URL });
    expect((await sim.get('/v1/models')).status()).toBe(401);
    await sim.dispose();
  });

  test('reads only test addresses from the test mailbox', async ({ kit }) => {
    await expect(kit.letters('ebru-1@7210533.xyz')).rejects.toThrow(/422/);
  });
});
