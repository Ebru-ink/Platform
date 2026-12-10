import { request } from '@playwright/test';
import { API_URL, SITE_URL, freshEmail } from '../../lib/env.ts';
import { account, NO_ADMIN, readRun } from '../../lib/api.ts';
import { expect, test } from '../fixtures.ts';

test.describe('running ebru (admins)', () => {
  test.skip(!readRun().admin, NO_ADMIN);
  test('an admin sees people, turns ebru’s own AI off and on for one, and invites someone', async ({ as, kit }) => {
    const admin = await as('admin');
    const people = await admin.json<{ people: { id: string; email: string; ai: boolean }[] }>('projects', 'GET', '/admin/people?q=e2e-');
    const omar = account('omar');
    expect(people.people.some((p) => p.email === omar.email)).toBe(true);

    const off = await admin.json<{ ai: boolean }>('projects', 'POST', `/admin/people/${omar.id}/ai`, { on: false });
    expect(off.ai).toBe(false);
    const on = await admin.json<{ ai: boolean }>('projects', 'POST', `/admin/people/${omar.id}/ai`, { on: true });
    expect(on.ai).toBe(true);

    const email = freshEmail('admininvite');
    const since = Date.now();
    const invited = await admin.json<{ invited: boolean; newAccount: boolean }>('projects', 'POST', '/admin/invites', { email, name: 'Rana Tarek', lang: 'en' });
    expect(invited).toMatchObject({ invited: true, newAccount: true });
    await kit.letter(email, since, /ebru/i);
  });

  test('a request to try ebru reaches the admins’ list, is declined, and no email goes to a real admin', async ({ as, kit }) => {
    const admin = await as('admin');
    const email = freshEmail('asker');
    const site = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: SITE_URL } });
    const since = Date.now();
    //the form was on screen for a few seconds, like a person filling it in (faster is taken for a bot and dropped)
    const sent = await site.post('/v1/public/access-requests', {
      data: { email, name: 'Test Asker', school: 'NOVA', team: 4, why: 'An end-to-end test of the request form.', lang: 'en', website: '', shown: Date.now() - 8_000 },
    });
    expect(sent.status()).toBeLessThan(300);
    await site.dispose();

    //the admins' letter about a test request is kept for the test address, never sent to an admin
    await kit.letter(email, since, /asked to try ebru/i);

    let request_: { $id: string } | undefined;
    await expect
      .poll(async () => {
        const list = await admin.json<{ requests: { $id: string; email: string }[] }>('projects', 'GET', '/admin/requests?status=open');
        request_ = list.requests.find((r) => r.email === email);
        return Boolean(request_);
      }, { timeout: 20_000 })
      .toBe(true);
    const declined = await admin.json<{ status: string }>('projects', 'POST', `/admin/requests/${request_!.$id}/decline`);
    expect(declined.status).toBe('declined');
  });

  test('someone who is not an admin is told so', async ({ as }) => {
    const nour = await as('nour');
    for (const path of ['/admin/people', '/admin/requests?status=open']) {
      expect((await nour.action('projects', 'GET', path)).status(), path).toBe(403);
    }
    expect((await nour.action('projects', 'POST', '/admin/invites', { email: freshEmail('nope'), lang: 'en' })).status()).toBe(403);
  });
});
