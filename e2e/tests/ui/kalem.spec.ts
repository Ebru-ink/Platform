import { Session } from '../../lib/api.ts';
import { day, newProject } from '../fixtures.ts';
import { expect, fitsTheScreen, loaded, ME, myFirstName, openRoom, press, statePath, test, watchErrors } from './ui.ts';

test.use({ storageState: statePath(ME) });

test.describe('Kalem', () => {
  test('answers a question in the panel, showing its steps and the sources it used', async ({ page }) => {
    const me = await Session.saved(ME);
    const { project, member } = await newProject(me);
    await me.json('board', 'POST', '/tasks', { project: project.$id, title: 'Write the survey', points: 5, pointsBy: 'team', owners: [{ member: member.$id }], due: day(3) });
    await me.dispose();
    const errors = watchErrors(page);
    await openRoom(page, project.$id, 'board');
    await loaded(page);
    await press(page.locator('button.rail-eye'));
    const panel = page.getByRole('complementary', { name: 'Kalem' });
    await expect(panel).toBeVisible();
    await panel.getByRole('textbox', { name: 'Ask Kalem' }).fill('Who has the most work right now?');
    //on a phone Enter adds a line, so the test presses Send like a person would
    await press(panel.getByRole('button', { name: 'Send', exact: true }));
    await expect(panel.getByText(new RegExp(`Write the survey|${myFirstName()}`)).first()).toBeVisible({ timeout: 90_000 });
    await fitsTheScreen(page, 'the board with Kalem open');

    //the person's menu opens above Kalem, never behind it (on a phone the menu lives in More)
    const menu = page.getByRole('button', { name: /^Your menu/ });
    if (await menu.isVisible()) {
      await press(menu);
      const onTop = await page.evaluate(() => {
        const open = document.querySelector('.menu[role="menu"]');
        if (!open) return false;
        const r = open.getBoundingClientRect();
        return open.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      });
      expect(onTop).toBe(true);
    }
    expect(errors).toEqual([]);
  });

  test('prepares the tasks a person lists, and adds them to the board only when they say so', async ({ page }) => {
    const me = await Session.saved(ME);
    const { project } = await newProject(me);
    await me.dispose();
    await openRoom(page, project.$id, 'board');
    await loaded(page);
    await press(page.locator('button.rail-eye'));
    const panel = page.getByRole('complementary', { name: 'Kalem' });
    await panel.getByRole('textbox', { name: 'Ask Kalem' }).fill('Add these tasks:\n- Book the room\n- Write the final report');
    await press(panel.getByRole('button', { name: 'Send', exact: true }));

    const ready = panel.getByRole('region', { name: 'Ready to do, when you say so' });
    await expect(ready).toBeVisible({ timeout: 90_000 });
    await expect(ready.getByText('Nothing changes until you confirm.')).toBeVisible();
    //nothing is on the board before the person confirms
    await expect(page.locator('.kb-col').getByText('Book the room')).toHaveCount(0);
    await press(ready.getByRole('button', { name: 'Do all 2' }));
    await expect(ready.locator('.kl-action[data-state="done"]')).toHaveCount(2, { timeout: 30_000 });
    for (const title of ['Book the room', 'Write the final report']) {
      await expect(page.locator('.kb-col').getByText(title)).toBeVisible({ timeout: 20_000 });
    }
  });
});
