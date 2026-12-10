import { SIM_URL, secret } from '../../lib/env.ts';
import { body, day, expect, join, newProject, test } from '../fixtures.ts';

// Kalem answers the test accounts through the simulator (prepare sets it as their own AI provider): every feature runs
// its real path through the API, the worker and the database, with answers shaped like a model's and no AI credit.

test.describe('Kalem', () => {
  test('is on for the project and answers through the person’s own provider', async ({ as }) => {
    const laila = await as('laila');
    const { project } = await newProject(laila);
    const status = await laila.json<{ ready: boolean; on: boolean; own: boolean }>('kalem', 'GET', `/status?project=${project.$id}`);
    expect(status).toMatchObject({ on: true, own: true });
    const mine = await laila.json<{ own: { baseUrl: string; last4: string; models: { answer: string } } }>('kalem', 'GET', '/me/ai');
    expect(mine.own.baseUrl).toBe(SIM_URL + '/v1');
    expect(mine.own.last4).toBe(secret('KALEMSIM_KEY').slice(-4));
    const listed = await laila.json<{ models: string[]; listed: boolean }>('kalem', 'POST', '/me/ai/models', { baseUrl: SIM_URL + '/v1', key: '' });
    expect(listed.models).toContain('ebru-sim/kalem');
    const refused = await laila.action('kalem', 'PUT', '/me/ai', { baseUrl: 'http://127.0.0.1/v1', key: 'x', models: { answer: 'm' } });
    //if it were taken, laila must still answer through the simulator for the tests after this one
    if (refused.ok()) await laila.useSimulatedKalem();
    expect(refused.status(), 'only public https providers').toBeGreaterThanOrEqual(400);
  });

  test('fills a task form, and says each step while it writes', async ({ as }) => {
    const laila = await as('laila');
    const { project } = await newProject(laila);
    const input = { form: 'task', project: project.$id, values: { title: '', notes: '' }, field: 'notes', text: 'Write the literature review by ' + day(10), files: [], lang: 'en' };

    const plain = await laila.json<{ draft: { title: string; notes: string; points: number; due: string } }>('kalem', 'POST', '/fill', input);
    expect(plain.draft.title).toMatch(/literature review/i);
    expect(plain.draft.notes).toContain('Done when');
    expect(plain.draft.due).toBe(day(10));

    const streamed = await laila.action('kalem', 'POST', '/fill', input, { Accept: 'application/x-ndjson, application/json' });
    expect(streamed.headers()['content-type']).toContain('application/x-ndjson');
    const lines = (await streamed.text()).trim().split('\n').map((l) => JSON.parse(l));
    const steps = lines.filter((l) => l.progress).map((l) => l.progress);
    expect(steps[0]).toMatchObject({ step: 'read' });
    expect(steps.some((s) => s.step === 'write' && s.field === 'notes')).toBe(true);
    expect(steps.at(-1)).toMatchObject({ step: 'check' });
    expect(lines.at(-1)).toMatchObject({ status: 200 });
    expect(lines.at(-1).body.draft.title).toMatch(/literature review/i);
  });

  test('fills a new project from a brief: tasks, criteria and dates', async ({ as }) => {
    const laila = await as('laila');
    const brief = 'Campus bike-share study\nCourse: Technical English II\nDue ' + day(25) + '\n- Write the survey questions\n- Run the survey with 40 students\nResearch – 30 marks\nUses five sources\nPresentation: 20';
    const out = await laila.json<{ draft: { name: string; course: string; deadline: string; tasks: unknown[]; criteria: { name: string; marks: number }[] } }>('kalem', 'POST', '/fill', {
      form: 'project', values: {}, field: 'description', text: 'Fill it from the brief', files: [{ name: 'brief.txt', text: brief }], lang: 'en',
    });
    expect(out.draft).toMatchObject({ name: 'Campus bike-share study', course: 'Technical English II', deadline: day(25) });
    expect(out.draft.tasks).toHaveLength(2);
    expect(out.draft.criteria.map((c) => c.marks)).toEqual([30, 20]);
  });

  test('answers a question by looking at the board, step by step, with real citations', async ({ as }) => {
    const laila = await as('laila');
    const { project, member } = await newProject(laila);
    await join(laila, project.$id, 'omar');
    await laila.json('board', 'POST', '/tasks', { project: project.$id, title: 'Write the survey', points: 5, pointsBy: 'team', owners: [{ member: member.$id }], due: day(3) });

    const asked = await laila.json<{ question: string; answer: string; chat: string }>('kalem', 'POST', '/ask', { project: project.$id, question: 'Who has the most work right now?' });
    await laila.json('kalem', 'POST', `/runs/${asked.answer}`, { question: asked.question, lang: 'en' });
    let row: { status: string; body: string; steps: string; cites: string } = { status: 'working', body: '', steps: '[]', cites: '{}' };
    await expect
      .poll(async () => {
        row = await body(await laila.call('GET', `/v1/platform/rows/threads/${asked.answer}`));
        return row.status;
      }, { timeout: 90_000, intervals: [2_000] })
      .toBe('done');
    const steps = JSON.parse(row.steps) as { tool: string; state: string }[];
    expect(steps.map((s) => s.tool)).toEqual(expect.arrayContaining(['read_board', 'check_workload']));
    expect(steps.every((s) => s.state !== 'running')).toBe(true);
    expect(row.body).toMatch(/\[(P|T)\d+\]|Laila/);
  });

  test('prepares the tasks a person lists, for them to confirm', async ({ as }) => {
    const laila = await as('laila');
    const { project } = await newProject(laila);
    const asked = await laila.json<{ question: string; answer: string }>('kalem', 'POST', '/ask', {
      project: project.$id, question: 'Add these tasks:\n- Book the room\n- Write the final report',
    });
    await laila.json('kalem', 'POST', `/runs/${asked.answer}`, { question: asked.question, lang: 'en' });
    let cites: { actions?: { id: string; kind: string; title: string }[] } = {};
    await expect
      .poll(async () => {
        const row = await body<{ status: string; cites: string }>(await laila.call('GET', `/v1/platform/rows/threads/${asked.answer}`));
        cites = row.cites ? JSON.parse(row.cites) : {};
        return row.status;
      }, { timeout: 90_000, intervals: [2_000] })
      .toBe('done');
    expect(cites.actions?.map((a) => a.title)).toEqual(['Book the room', 'Write the final report']);
    const marked = await laila.json<{ state: string }>('kalem', 'POST', `/answers/${asked.answer}/actions`, { actions: cites.actions!.map((a) => a.id), state: 'done' });
    expect(marked.state).toBe('done');
  });

  test('proposes a fairer split when asked; the owner dismisses one and applies the next', async ({ as }) => {
    const laila = await as('laila');
    const { project, member } = await newProject(laila);
    const omar = await join(laila, project.$id, 'omar');
    for (const title of ['Write the survey', 'Analyse the answers', 'Draft the report']) {
      await laila.json('board', 'POST', '/tasks', { project: project.$id, title, points: 5, pointsBy: 'team', owners: [{ member: member.$id }], due: day(6) });
    }
    const proposal = async () => {
      const asked = await laila.json<{ question: string; answer: string }>('kalem', 'POST', '/ask', { project: project.$id, question: 'The work is uneven. Can you even it out so it is fairer?' });
      await laila.json('kalem', 'POST', `/runs/${asked.answer}`, { question: asked.question, lang: 'en' });
      let moves: string[] = [];
      await expect
        .poll(async () => {
          const row = await body<{ status: string; moves?: string[] }>(await laila.call('GET', `/v1/platform/rows/threads/${asked.answer}`));
          moves = row.moves ?? [];
          return row.status;
        }, { timeout: 90_000, intervals: [2_000] })
        .toBe('done');
      expect(moves.length, 'Kalem proposed a move').toBeGreaterThan(0);
      return moves[0];
    };
    const dismissed = await laila.json<{ status: string }>('board', 'POST', `/moves/${await proposal()}/dismiss`);
    expect(dismissed.status).toBe('dismissed');
    const applied = await laila.json<{ move: { status: string }; task: Record<string, unknown> }>('board', 'POST', `/moves/${await proposal()}/apply`);
    expect(applied.move.status).toBe('applied');
    expect(JSON.stringify(applied.task), 'the task moved to Omar').toContain(omar.member);
    await omar.session.dispose();
  });

  test('reads meeting notes, a rubric, a task’s size and the team’s log', async ({ as }) => {
    const laila = await as('laila');
    const { project, member } = await newProject(laila);
    const notes = await laila.json<{ tasks: { title: string; owner: string | null }[]; decisions: unknown[]; questions: string[] }>('kalem', 'POST', '/capture', {
      project: project.$id, lang: 'en', text: 'Nour Hassan: I\'ll write the intro by Thursday\nOmar: we agreed to use the campus survey\nOmar: who books the room?',
    });
    expect(notes.tasks[0].title).toMatch(/write the intro/i);
    expect(notes.decisions).toHaveLength(1);
    expect(notes.questions).toHaveLength(1);

    const rubric = await laila.json<{ criteria: { name: string; marks: number }[] }>('kalem', 'POST', '/rubric', { project: project.$id, text: 'Rubric\nResearch – 30 marks\nReport: 50\nPresentation: 20' });
    expect(rubric.criteria.map((c) => c.marks)).toEqual([30, 50, 20]);

    const size = await laila.json<{ points: number; confidence: string; why: string }>('kalem', 'POST', '/estimate', { project: project.$id, title: 'Write the final report chapter', notes: '', lang: 'en' });
    expect([1, 2, 3, 5, 8, 13]).toContain(size.points);
    expect(size.why.length).toBeGreaterThan(10);

    await laila.json('board', 'POST', '/tasks', { project: project.$id, title: 'Make the slides', points: 2, pointsBy: 'team', owners: [{ member: member.$id }], due: day(2) });
    const log = await laila.json<{ people: unknown[]; note: string }>('kalem', 'POST', '/log', { project: project.$id, lang: 'en' });
    expect(log.note.length).toBeGreaterThan(10);
  });

  test('writes today’s brief on the worker', async ({ as }) => {
    const laila = await as('laila');
    const { project, member } = await newProject(laila);
    await laila.json('board', 'POST', '/tasks', { project: project.$id, title: 'Write the survey', points: 3, pointsBy: 'team', owners: [{ member: member.$id }], due: day(1) });
    const queued = await laila.json<{ status: string }>('brief', 'POST', '/brief?async=1', { project: project.$id, lang: 'en', async: true });
    expect(queued.status).toBe('working');
    await expect
      .poll(async () => (await laila.json<{ status: string }>('brief', 'GET', `/status?project=${project.$id}&lang=en`)).status, { timeout: 90_000, intervals: [2_000] })
      .toBe('done');
  });
});
