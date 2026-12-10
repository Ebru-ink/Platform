import type { Page } from '@playwright/test';
import { Session } from '../../lib/api.ts';
import { day, newProject } from '../fixtures.ts';
import { APP_URL, ME, expect, loaded, openRoom, statePath, test } from './ui.ts';

test.use({ storageState: statePath(ME) });

//what a screen reader and a keyboard need on every screen: a language, a name for every control a person can reach,
//a label for every field, words for every picture, and one main landmark
async function unnamed(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"], [inert]');
    };
    const words = (el: Element) => {
      const by = el.getAttribute('aria-labelledby');
      const labelled = by ? by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
      const labels = 'labels' in el && (el as HTMLInputElement).labels ? [...(el as HTMLInputElement).labels!].map((l) => l.textContent ?? '').join(' ') : '';
      const own = el.matches('input, textarea, select') ? '' : (el.textContent ?? '');
      const alt = [...el.querySelectorAll('img[alt], svg[aria-label]')].map((i) => i.getAttribute('alt') ?? i.getAttribute('aria-label') ?? '').join(' ');
      return [el.getAttribute('aria-label') ?? '', labelled, labels, own, alt, el.getAttribute('title') ?? ''].join(' ').trim();
    };
    const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
    const problems: string[] = [];
    if (!document.documentElement.lang) problems.push('html has no lang');
    if (document.querySelectorAll('main').length !== 1) problems.push(`${document.querySelectorAll('main').length} main landmarks`);
    const controls = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="radio"], [role="checkbox"], [role="tab"], [role="switch"]';
    for (const el of document.querySelectorAll(controls)) {
      if (shown(el) && !words(el)) problems.push(`no name: ${describe(el)}`);
    }
    for (const img of document.querySelectorAll('img')) {
      if (shown(img) && !img.hasAttribute('alt')) problems.push(`no alt: ${describe(img)}`);
    }
    return problems;
  });
}

test('every screen names its controls, labels its fields and describes its pictures', async ({ page }) => {
  const me = await Session.saved(ME);
  const { project, member } = await newProject(me);
  await me.json('board', 'POST', '/tasks', { project: project.$id, title: 'Write the survey', points: 3, pointsBy: 'team', owners: [{ member: member.$id }], due: day(4) });
  await me.dispose();
  const found: Record<string, string[]> = {};
  for (const [name, path] of [
    ['projects', '/'],
    ['new project', '/#/new'],
    ['settings', '/#/settings'],
    ['feedback', '/#/feedback'],
  ] as const) {
    await page.goto(APP_URL + path);
    await loaded(page);
    const problems = await unnamed(page);
    if (problems.length) found[name] = problems;
  }
  for (const room of ['', 'board', 'proof', 'rubric', 'guard', 'report', 'team', 'skills', 'settings']) {
    await openRoom(page, project.$id, room);
    await loaded(page);
    const problems = await unnamed(page);
    if (problems.length) found[room || 'overview'] = problems;
  }
  expect(found).toEqual({});
});
