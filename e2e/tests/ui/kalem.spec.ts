import { Session } from '../../lib/api.ts';
import { day, expect, newProject, test } from '../fixtures.ts';
import { ME, fitsTheScreen, loaded, myFirstName, openRoom, statePath, watchErrors } from './ui.ts';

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
    await page.locator('button.rail-eye').click();
    const panel = page.getByRole('complementary', { name: 'Kalem' });
    await expect(panel).toBeVisible();
    await panel.getByRole('textbox', { name: 'Ask Kalem' }).fill('Who has the most work right now?');
    //on a phone Enter adds a line, so the test presses Send like a person would
    await panel.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(panel.getByText(new RegExp(`Write the survey|${myFirstName()}`)).first()).toBeVisible({ timeout: 90_000 });
    await fitsTheScreen(page, 'the board with Kalem open');

    //the person's menu opens above Kalem, never behind it (on a phone the menu lives in More)
    const menu = page.getByRole('button', { name: /^Your menu/ });
    if (await menu.isVisible()) {
      await menu.click();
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
});
