import { Session, readRun } from '../../lib/api.ts';
import { tag } from '../../lib/env.ts';
import { body, day, newProject } from '../fixtures.ts';
import { APP_URL, expect, fitsTheScreen, isPhone, loaded, ME, openRoom, press, statePath, test, watchErrors } from './ui.ts';

test.use({ storageState: statePath(ME) });

test.describe('a project', () => {
  test('is made from a line with Kalem: its steps show, its draft is checked, and the project opens', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(APP_URL + '/#/new');
    await expect(page.getByRole('heading', { name: 'A new project' })).toBeVisible();
    await fitsTheScreen(page, 'the new project page');
    //the zone the device reports, which the project is made in (some phones report a bare offset)
    const reported = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    console.log(`device time zone: ${reported}`);

    const kalem = page.locator('.kf');
    await kalem.getByRole('textbox', { name: 'Ask Kalem to fill this' }).fill(`Campus bike-share study ${tag()} due ${day(20)}`);
    await press(kalem.getByRole('button', { name: 'Fill', exact: true }));
    //kalem says what it does while it writes, then shows each change before and after
    const draft = page.locator('.kf-draft');
    await expect(draft.getByRole('heading', { name: "Kalem's draft" })).toBeVisible({ timeout: 45_000 });
    await expect(draft.getByRole('checkbox').first()).toHaveAttribute('aria-checked', 'true');
    await fitsTheScreen(page, 'the new project page with Kalem’s draft');
    await press(draft.getByRole('button', { name: 'Use all' }));
    await expect(page.getByRole('textbox', { name: 'Project name' })).not.toHaveValue('');

    const deadline = page.locator('input[type="date"]').last();
    if (!(await deadline.inputValue())) await deadline.fill(day(20));
    await press(page.getByRole('button', { name: 'Create the project' }));
    await expect(page).toHaveURL(/#\/p\/[A-Za-z0-9._-]+$/, { timeout: 30_000 });
    await expect(page.locator('.home')).toBeVisible();

    //the project keeps the device's zone by name: a whole-hour offset gets that offset's name (+00:00 is UTC), and any
    //other offset leaves the server's default
    const me = await Session.saved(ME);
    const id = new URL(page.url()).hash.split('/').pop();
    const { timezone } = await body<{ timezone: string }>(await me.call('GET', `/v1/platform/rows/projects/${id}`));
    await me.dispose();
    if (/^[+-]\d{2}:00$/.test(reported)) expect(timezone).toMatch(/^(UTC|Etc\/GMT[+-]\d{1,2})$/);
    else if (/^[+-]\d{2}:\d{2}$/.test(reported)) expect(timezone).toBe('Africa/Cairo');
    else expect(timezone).toBe(reported);
    expect(errors).toEqual([]);
  });

  test('a project the person is not in says so plainly, and stays where it is', async ({ page }) => {
    const { outsideProject } = readRun();
    await openRoom(page, outsideProject);
    await expect(page.getByRole('heading', { name: /^(This project is not here\.|You cannot open this project\.)$/ })).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(new RegExp(`#/p/${outsideProject}$`));
  });

  test('every room opens, fits the screen and has no errors', async ({ page }) => {
    const me = await Session.saved(ME);
    const { project, member } = await newProject(me);
    await me.json('board', 'POST', '/tasks', { project: project.$id, title: 'Write the survey', points: 3, pointsBy: 'team', owners: [{ member: member.$id }], due: day(4) });
    await me.dispose();
    const errors = watchErrors(page);
    for (const room of ['', 'board', 'proof', 'rubric', 'guard', 'report', 'team', 'skills', 'settings']) {
      await openRoom(page, project.$id, room);
      await loaded(page);
      await fitsTheScreen(page, `the ${room || 'overview'} room`);
    }
    expect(errors).toEqual([]);
    //the overview fills the screen down to its bottom on a computer
    if (!(await isPhone(page))) {
      await openRoom(page, project.$id);
      await loaded(page);
      const gap = await page.evaluate(() => window.innerHeight - (document.querySelector('.home')?.getBoundingClientRect().bottom ?? 0));
      expect(Math.abs(gap)).toBeLessThanOrEqual(4);
    }
  });
});
