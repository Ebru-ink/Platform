import { Session } from '../../lib/api.ts';
import { tag } from '../../lib/env.ts';
import { day, newProject } from '../fixtures.ts';
import { expect, fitsTheScreen, isPhone, loaded, ME, openRoom, press, said, statePath, test, watchErrors } from './ui.ts';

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
    await press(page.getByRole('button', { name: '+ New task' }).first());
    await page.getByRole('textbox', { name: 'What has to be done' }).fill(title);
    await press(page.getByRole('button', { name: 'Add the task' }));
    await expect(page.getByText(title)).toBeVisible({ timeout: 20_000 });
    await fitsTheScreen(page, 'the board');

    await press(page.getByRole('button', { name: said('Open Book the room') }));
    const sheet = page.getByRole('complementary', { name: 'Book the room' });
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('data-on', 'true');
    await fitsTheScreen(page, 'the board with a task open');
    expect(errors).toEqual([]);
  });

  test('the search box (Ctrl K) finds a room and jumps to it', async ({ page }) => {
    const me = await Session.saved(ME);
    const { project } = await newProject(me);
    await me.dispose();
    await openRoom(page, project.$id, 'board');
    await loaded(page);
    test.skip(await isPhone(page), 'a phone has no keyboard shortcut');
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.locator('.palette-box');
    await expect(palette).toBeVisible();
    await palette.getByPlaceholder('Search tasks, people and rooms, or what to do…').fill('team');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#/p/${project.$id}/team$`));
    await expect(palette).toHaveCount(0);
  });
});
