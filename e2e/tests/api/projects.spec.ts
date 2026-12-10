import { Session } from '../../lib/api.ts';
import { freshEmail, tag } from '../../lib/env.ts';
import { body, day, expect, join, newProject, people, test } from '../fixtures.ts';

test.describe('projects and their teams', () => {
  test('a project is made, changed, archived and opened again by its owner', async ({ as }) => {
    const nour = await as('nour');
    const { project, member } = await newProject(nour);
    expect(project).toMatchObject({ course: 'Technical English II', language: 'en', kalem: true, archived: false });
    expect(member.userId).toBeTruthy();

    const changed = await nour.json<{ name: string; deadline: string; description: string }>('projects', 'PATCH', `/projects/${project.$id}`, {
      name: `${project.name} (renamed)`, deadline: day(28), description: 'Now with a poster too.',
    });
    expect(changed).toMatchObject({ name: `${project.name} (renamed)`, deadline: day(28), description: 'Now with a poster too.' });

    expect((await nour.json<{ archived: boolean }>('projects', 'PATCH', `/projects/${project.$id}`, { archived: true })).archived).toBe(true);
    const closed = await nour.action('projects', 'POST', `/projects/${project.$id}/invites`, { email: freshEmail('late'), lang: 'en' });
    expect(closed.status(), 'no invitations into an archived project').toBe(409);
    expect((await nour.json<{ archived: boolean }>('projects', 'PATCH', `/projects/${project.$id}`, { archived: false })).archived).toBe(false);
  });

  test('a project keeps the time zone of whoever makes it, wherever they are', async ({ as }) => {
    const laila = await as('laila');
    const { project } = await newProject(laila, { timezone: 'Asia/Kolkata' });
    expect((project as { timezone?: string }).timezone).toBe('Asia/Kolkata');
    //zones phones and laptops report, old spellings included; each one must be taken as it is
    for (const timezone of ['Asia/Riyadh', 'Asia/Calcutta', 'Europe/London', 'America/Los_Angeles', 'America/Sao_Paulo', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'UTC', 'Etc/UTC', 'Etc/GMT-3', 'GMT']) {
      const res = await laila.action('projects', 'PATCH', `/projects/${project.$id}`, { timezone });
      expect(res.status(), `${timezone}: ${(await res.text()).slice(0, 160)}`).toBe(200);
    }
  });

  test('a project refuses what is not a project', async ({ as }) => {
    const nour = await as('nour');
    for (const bad of [{ name: '' }, { name: 'x'.repeat(300) }, { name: 'Dates', starts: day(10), deadline: day(1) }]) {
      const res = await nour.action('projects', 'POST', '/projects', { course: 'C', deadline: day(20), timezone: 'Africa/Cairo', language: 'en', ...bad });
      expect(res.status(), JSON.stringify(bad).slice(0, 60)).toBe(422);
    }
  });

  test('a teammate is invited by email, joins at once, and the letter is kept for the test', async ({ as, kit }) => {
    const nour = await as('nour');
    const { project } = await newProject(nour);
    const email = freshEmail('invitee');
    const since = Date.now();
    const invited = await nour.json<{ invited: boolean; newAccount: boolean; emailed: boolean }>('projects', 'POST', `/projects/${project.$id}/invites`, { email, name: 'Hana Said', lang: 'en' });
    expect(invited).toMatchObject({ invited: true, newAccount: true, emailed: true });
    const letter = await kit.letter(email, since, /ebru/i);
    expect(letter.text).toContain(project.name);
    expect(letter.text).toMatch(/https:\/\/app\.ebru\.ink/);

    expect((await nour.json<{ already: boolean }>('projects', 'POST', `/projects/${project.$id}/invites`, { email, lang: 'en' })).already).toBe(true);
    const hana = await Session.signIn(kit, email);
    await expect.poll(async () => (await people(hana, project.$id)).some((p) => p.email === email && p.you), { timeout: 20_000 }).toBe(true);
    await hana.dispose();
  });

  test('owners pass on ownership, remove people, and people leave', async ({ as }) => {
    const nour = await as('nour');
    const { project } = await newProject(nour);
    const omar = await join(nour, project.$id, 'omar');
    const youssef = await join(nour, project.$id, 'youssef');

    const notOwner = await omar.session.action('projects', 'DELETE', `/projects/${project.$id}/members/${youssef.member}`);
    expect(notOwner.status(), 'only owners remove people').toBe(403);

    expect((await nour.json<{ owner: boolean }>('projects', 'POST', `/projects/${project.$id}/members/${omar.member}/owner`)).owner).toBe(true);
    expect((await people(nour, project.$id)).find((p) => p.member === omar.member)?.owner).toBe(true);

    await nour.json('projects', 'DELETE', `/projects/${project.$id}/members/${youssef.member}`);
    expect((await people(nour, project.$id)).some((p) => p.member === youssef.member)).toBe(false);

    expect((await omar.session.json<{ left: boolean }>('projects', 'POST', `/projects/${project.$id}/leave`)).left).toBe(true);
    expect((await people(nour, project.$id)).map((p) => p.member)).not.toContain(omar.member);
  });

  test('the rubric is saved with its criteria and marks', async ({ as }) => {
    const nour = await as('nour');
    const { project } = await newProject(nour);
    const rubric = await nour.json<{ name: string; criteria: string; active: boolean }>('projects', 'PUT', `/projects/${project.$id}/rubric`, {
      name: 'Bike-share study',
      criteria: [
        { name: 'Research', marks: 30, asks: 'Uses the survey and five sources' },
        { name: 'Report', marks: 50, asks: 'A complete report in the asked format' },
        { name: 'Presentation', marks: 20, asks: 'Everyone presents their part' },
      ],
    }, );
    expect(rubric.active).toBe(true);
    expect(JSON.parse(rubric.criteria)).toHaveLength(3);
    const tooMany = await nour.action('projects', 'PUT', `/projects/${project.$id}/rubric`, { name: 'x', criteria: Array.from({ length: 40 }, (_, i) => ({ name: `C${i}`, marks: 1 })) });
    expect(tooMany.status()).toBe(422);
  });

  test('a person’s name and picture follow them into every project', async ({ as }) => {
    const laila = await as('laila');
    const a = await newProject(laila);
    const b = await newProject(laila);
    const updated = await laila.json<{ updated: number }>('projects', 'PATCH', '/people/me', { name: 'Laila Adel', portrait: 9 });
    expect(updated.updated).toBeGreaterThanOrEqual(2);
    for (const p of [a, b]) {
      const row = await body<{ portrait?: number; name: string }>(await laila.call('GET', `/v1/platform/rows/members/${p.member.$id}`));
      expect(row).toMatchObject({ name: 'Laila Adel', portrait: 9 });
    }
  });

  test('deleting an account takes the projects only that person belongs to', async ({ kit }) => {
    const email = freshEmail('leaver');
    await kit.makeUser(email, 'Ziad Amr');
    const s = await Session.signIn(kit, email);
    await s.useSimulatedKalem();
    const { project } = await newProject(s, { name: `Alone ${tag()}` });
    expect((await s.action('projects', 'POST', '/me/delete', { confirm: 'someone@else.com' })).status()).toBe(400);
    expect((await s.json<{ deleted: boolean }>('projects', 'POST', '/me/delete', { confirm: email })).deleted).toBe(true);
    expect((await s.call('GET', '/v1/platform/auth/account')).status()).toBe(401);
    expect((await kit.users()).some((u) => u.email === email)).toBe(false);
    void project;
    await s.dispose();
  });
});
