import { Session } from '../../lib/api.ts';
import { body, day, expect, join, newProject, test } from '../fixtures.ts';

interface TaskRow {
  $id: string;
  title: string;
  notes: string;
  status: string;
  points: number;
  pointsBy: string;
  owners: string[];
  due: string;
  version: number;
  accepted: boolean;
  reviewNote?: string | null;
  removed: boolean;
}

const task = (s: Session, id: string) => s.call('GET', `/v1/platform/rows/tasks/${id}`).then((r) => body<TaskRow>(r));

test.describe('the board', () => {
  test('a task goes from to do to done: made, started, handed in with proof, checked by a teammate', async ({ as }) => {
    const nour = await as('nour');
    const { project, member } = await newProject(nour);
    const omar = await join(nour, project.$id, 'omar');

    const made = await nour.json<TaskRow>('board', 'POST', '/tasks', {
      project: project.$id, title: 'Write the survey questions', notes: '- 10 questions\n- Done when: Omar checked them',
      points: 3, pointsBy: 'team', owners: [{ member: member.$id }], due: day(5), status: 'todo',
    });
    expect(made).toMatchObject({ title: 'Write the survey questions', status: 'todo', points: 3, owners: [member.$id], due: day(5) });

    const started = await nour.json<TaskRow>('board', 'PATCH', `/tasks/${made.$id}`, { version: made.version, status: 'doing' });
    expect(started.status).toBe('doing');

    const stale = await nour.action('board', 'PATCH', `/tasks/${made.$id}`, { version: made.version, title: 'Late change' });
    expect(stale.status(), 'an old version cannot overwrite a newer one').toBe(409);

    const proof = await nour.json<{ $id: string; kind: string }>('board', 'POST', '/evidence', {
      task: made.$id, kind: 'link', title: 'Survey draft', note: 'The ten questions, in the shared doc', url: 'https://example.com/survey-draft',
    });
    expect(proof.kind).toBe('link');

    //handed in means done by its owner and not yet accepted: a teammate's check accepts it or sends it back
    const handed = await nour.json<TaskRow>('board', 'POST', `/tasks/${made.$id}/deliver`, { version: started.version });
    expect(handed).toMatchObject({ status: 'done', accepted: false });

    const own = await nour.action('board', 'POST', `/tasks/${made.$id}/review`, { version: handed.version, accept: true, note: '' });
    expect(own.status(), 'the person who did the work does not check it').toBeGreaterThanOrEqual(400);

    const back = await omar.session.json<TaskRow>('board', 'POST', `/tasks/${made.$id}/review`, { version: handed.version, accept: false, note: 'Add a question about cost' });
    expect(back).toMatchObject({ status: 'doing', accepted: false });
    expect(back.reviewNote).toContain('cost');

    const again = await nour.json<TaskRow>('board', 'POST', `/tasks/${made.$id}/deliver`, { version: back.version });
    const accepted = await omar.session.json<TaskRow>('board', 'POST', `/tasks/${made.$id}/review`, { version: again.version, accept: true, note: '' });
    expect(accepted).toMatchObject({ status: 'done', accepted: true });

    const reopened = await nour.json<TaskRow>('board', 'POST', `/tasks/${made.$id}/reopen`, { version: accepted.version });
    expect(reopened.status).not.toBe('done');
  });

  test('Kalem sizes a task nobody sized, and reads its proof (through the simulator)', async ({ as }) => {
    const nour = await as('nour');
    const { project, member } = await newProject(nour);
    //a task made without points waits for Kalem's estimate
    const made = await nour.json<TaskRow>('board', 'POST', '/tasks', {
      project: project.$id, title: 'Write the final report chapter', owners: [{ member: member.$id }], due: day(9), status: 'todo',
    });
    expect(made.pointsBy).toBe('pending');
    await expect.poll(async () => (await task(nour, made.$id)).pointsBy, { timeout: 60_000, intervals: [2_000] }).toBe('kalem');
    expect([1, 2, 3, 5, 8, 13]).toContain((await task(nour, made.$id)).points);

    const proof = await nour.json<{ $id: string }>('board', 'POST', '/evidence', { task: made.$id, kind: 'doc', title: 'Chapter draft', note: 'Sections 1 to 3 with the survey charts', url: 'https://example.com/chapter' });
    await expect
      .poll(async () => (await body<{ judgedBy: string; relevance: number | null }>(await nour.call('GET', `/v1/platform/rows/evidence/${proof.$id}`))).relevance, { timeout: 60_000, intervals: [2_000] })
      .not.toBeNull();
  });

  test('tasks are changed, removed and brought in together', async ({ as }) => {
    const nour = await as('nour');
    const { project, member } = await newProject(nour);
    const batch = await nour.json<{ tasks: TaskRow[]; decisions: { $id: string; body: string }[] }>('board', 'POST', '/batch', {
      project: project.$id,
      create: [
        { title: 'Book the room', points: 1, pointsBy: 'team', owners: [{ member: member.$id }], due: day(2) },
        { title: 'Make the slides', points: 2, pointsBy: 'team', owners: [{ member: member.$id }], due: day(12) },
      ],
      decisions: [{ body: 'We present on the last Thursday.' }],
    }, );
    expect(batch.tasks).toHaveLength(2);
    expect(batch.decisions[0].body).toContain('Thursday');

    const edited = await nour.json<TaskRow>('board', 'PATCH', `/tasks/${batch.tasks[1].$id}`, { version: batch.tasks[1].version, title: 'Make the slides (12 max)', points: 3, due: day(13) });
    expect(edited).toMatchObject({ title: 'Make the slides (12 max)', points: 3, due: day(13) });

    expect((await nour.action('board', 'DELETE', `/tasks/${batch.tasks[0].$id}?version=${batch.tasks[0].version}`)).ok()).toBe(true);
    expect((await task(nour, batch.tasks[0].$id)).removed).toBe(true);

    const imported = await nour.json<{ tasks: number; decisions: number }>('board', 'POST', '/tasks/import', {
      project: project.$id, tasks: [{ title: 'Print the posters', points: 1, pointsBy: 'team', due: day(14) }], decisions: [{ body: 'Posters in A3.' }],
    });
    expect(imported).toEqual({ tasks: 1, decisions: 1 });

    const decision = await nour.json<{ $id: string }>('board', 'POST', '/decisions', { project: project.$id, body: 'Omar checks the survey.', tasks: [] });
    expect((await nour.action('board', 'DELETE', `/decisions/${decision.$id}`)).ok()).toBe(true);
  });

  test('someone outside the project sees none of it and changes none of it', async ({ as }) => {
    const nour = await as('nour');
    const laila = await as('laila');
    const { project, member } = await newProject(nour);
    const made = await nour.json<TaskRow>('board', 'POST', '/tasks', { project: project.$id, title: 'Private work', points: 2, pointsBy: 'team', owners: [{ member: member.$id }], due: day(3) });
    expect((await laila.call('GET', `/v1/platform/rows/tasks/${made.$id}`)).status()).toBeGreaterThanOrEqual(400);
    expect((await laila.action('board', 'PATCH', `/tasks/${made.$id}`, { version: made.version, title: 'Not mine' })).status()).toBeGreaterThanOrEqual(400);
    expect((await laila.action('board', 'POST', '/tasks', { project: project.$id, title: 'Sneaky', points: 1, pointsBy: 'team' })).status()).toBeGreaterThanOrEqual(400);
    expect((await laila.action('projects', 'GET', `/projects/${project.$id}/people`)).status()).toBeGreaterThanOrEqual(400);
  });
});
