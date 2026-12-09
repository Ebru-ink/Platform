import { Session } from '../../lib/api.ts';
import { tag } from '../../lib/env.ts';
import { day, expect, newProject, test } from '../fixtures.ts';
import { ME, fitsTheScreen, isPhone, loaded, openRoom, statePath, watchErrors } from './ui.ts';

test.use({ storageState: statePath(ME) });

test.describe('the board', () => {
  test('takes a new task, keeps its three columns one height, and opens a task', async ({ page }) => {
    const me = await Session.saved(ME);
    const { project, member } = await newProject(me);
    await me.json('board', 'POST', '/tasks', { project: project.$id, title: 'Book the room', points: 1, pointsBy: 'team', owners: [{ member: member.$id }], due: day(2) });
    await me.dispose();
    const errors = watchErrors(page);
    await openRoom(page, project.$id, 'board');
    await loaded(page);
    await expect(page.getByText('Book the room')).toBeVisible({ timeout: 20_000 });

    if (!(await isPhone(page))) {
      const heights = await page.evaluate(() => [...document.querySelectorAll('.kb-col')].map((c) => Math.round(c.getBoundingClientRect().height)));
      expect(new Set(heights).size, `column heights ${heights.join(', ')}`).toBe(1);
    }

    const title = `Make the slides ${tag()}`;
    await page.getByRole('button', { name: '+ New task' }).first().click();
    await page.getByRole('textbox', { name: 'What has to be done' }).fill(title);
    await page.getByRole('button', { name: 'Add the task' }).click();
    await expect(page.getByText(title)).toBeVisible({ timeout: 20_000 });
    await fitsTheScreen(page, 'the board');

    await page.getByRole('button', { name: 'Open Book the room' }).click();
    const sheet = page.getByRole('complementary', { name: 'Book the room' });
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('data-on', 'true');
    await fitsTheScreen(page, 'the board with a task open');
    expect(errors).toEqual([]);
  });
});
