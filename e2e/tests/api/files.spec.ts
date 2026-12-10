import { request } from '@playwright/test';
import { body, day, expect, join, newProject, test } from '../fixtures.ts';

// a real PNG (1×1), so the file checks the API runs on uploads see a real image
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test.describe('files for proof', () => {
  test('a file is uploaded privately, becomes proof, and only the team can download it', async ({ as }) => {
    const nour = await as('nour');
    const laila = await as('laila');
    const { project, member } = await newProject(nour);
    const omar = await join(nour, project.$id, 'omar');
    const made = await nour.json<{ $id: string }>('board', 'POST', '/tasks', { project: project.$id, title: 'Chart the survey', points: 2, pointsBy: 'team', owners: [{ member: member.$id }], due: day(4) });

    const route = `/v1/platform/projects/${project.$id}/uploads`;
    const start = await nour.call('POST', route, { name: 'survey-chart.png', size: PNG.length }, { 'Idempotency-Key': crypto.randomUUID() });
    expect(start.status()).toBeLessThan(300);
    const upload = await body<{ id: string; url: string; contentType: string }>(start);
    expect(upload.url).toMatch(/^https:\/\//);

    const storage = await request.newContext();
    const put = await storage.put(upload.url, { data: PNG, headers: { 'Content-Type': upload.contentType } });
    expect(put.ok()).toBe(true);
    await storage.dispose();

    const done = await body<{ status: string }>(await nour.call('POST', `${route}/${upload.id}/complete`));
    expect(done.status).not.toBe('rejected');

    const proof = await nour.json<{ $id: string; file: string }>('board', 'POST', '/evidence', { task: made.$id, kind: 'screenshot', title: 'Survey chart', note: 'Answers by year', file: upload.id });
    expect(proof.file).toBe(upload.id);

    //a new file is checked first (under a second usually); it opens once it has passed
    await expect
      .poll(async () => (await nour.call('GET', `${route}/${upload.id}/download`)).status(), { timeout: 30_000, intervals: [500, 1_000, 2_000] })
      .toBeLessThan(400);
    const teammate = await omar.session.call('GET', `${route}/${upload.id}/download`);
    expect(teammate.status()).toBeLessThan(400);
    const stranger = await laila.call('GET', `${route}/${upload.id}/download`);
    expect(stranger.status()).toBeGreaterThanOrEqual(400);
  });

  test('an upload too big or of no size is refused before anything is stored', async ({ as }) => {
    const nour = await as('nour');
    const { project } = await newProject(nour);
    const route = `/v1/platform/projects/${project.$id}/uploads`;
    for (const size of [0, 200 * 1024 * 1024]) {
      const res = await nour.call('POST', route, { name: 'big.pdf', size }, { 'Idempotency-Key': crypto.randomUUID() });
      expect(res.status(), `size ${size}`).toBeGreaterThanOrEqual(400);
    }
  });
});
