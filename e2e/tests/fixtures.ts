import { test as base, expect } from '@playwright/test';
import { Session, TestKit, account, body } from '../lib/api.ts';
import { tag } from '../lib/env.ts';

export { expect, body };

interface Made {
  project: { $id: string; name: string; [k: string]: unknown };
  member: { $id: string; userId: string; [k: string]: unknown };
}

/** A day n days from today, as the forms write it. */
export const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** A project of the run's own, made through the projects service as the web app makes it. */
export async function newProject(owner: Session, extra: Record<string, unknown> = {}): Promise<Made> {
  return owner.json<Made>('projects', 'POST', '/projects', {
    name: `E2E ${tag()}`,
    course: 'Technical English II',
    description: 'A study of a campus bike-share, with a survey of 40 students and a short talk.',
    starts: day(0),
    deadline: day(21),
    timezone: 'Africa/Cairo',
    language: 'en',
    kalem: true,
    ...extra,
  });
}

export interface TeamPerson {
  member: string;
  userId: string;
  name: string;
  email: string;
  owner: boolean;
  joined: boolean;
  you: boolean;
}

/** The project's people as the team page shows them. */
export async function people(s: Session, project: string): Promise<TeamPerson[]> {
  return (await s.json<{ people: TeamPerson[] }>('projects', 'GET', `/projects/${project}/people`)).people;
}

/**
 * Brings a saved test account into the project through the app's own invitation (they join at once), and waits for
 * their member row, which the membership's event makes.
 */
export async function join(owner: Session, project: string, key: string): Promise<{ session: Session; member: string }> {
  const person = account(key);
  await owner.json('projects', 'POST', `/projects/${project}/invites`, { email: person.email, name: person.name, lang: 'en' });
  const session = await Session.saved(key);
  for (let i = 0; i < 20; i++) {
    const me = (await people(session, project).catch(() => [])).find((p) => p.userId === person.id && p.member);
    if (me) return { session, member: me.member };
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error(`${person.email} did not get a member row in ${project}`);
}

type Fixtures = { kit: TestKit; as: (key: string) => Promise<Session> };

export const test = base.extend<Fixtures>({
  kit: async ({}, use) => {
    const kit = await TestKit.open();
    await use(kit);
    await kit.dispose();
  },
  as: async ({}, use) => {
    const opened: Session[] = [];
    await use(async (key: string) => {
      const s = await Session.saved(key);
      opened.push(s);
      return s;
    });
    for (const s of opened) await s.dispose();
  },
});
