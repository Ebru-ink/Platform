import { Session } from '../../lib/api.ts';
import { body, day, newProject } from '../fixtures.ts';
import { ME, expect, fitsTheScreen, loaded, openRoom, statePath, test, watchErrors } from './ui.ts';

test.use({ storageState: statePath(ME) });

test.describe('proof', () => {
  test('a task is started on the board, given a link as proof and handed in for a teammate’s check', async ({ page }) => {
    const me = await Session.saved(ME);
    const { project, member } = await newProject(me);
    const title = 'Write the survey';
    const task = await me.json<{ $id: string }>('board', 'POST', '/tasks', { project: project.$id, title, points: 3, pointsBy: 'team', owners: [{ member: member.$id }], due: day(5) });
    const errors = watchErrors(page);
    await openRoom(page, project.$id, 'board');
    await loaded(page);

    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page.locator('.kb-col[data-col="doing"]').getByText(title)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Hand in', exact: true }).click();
    const sheet = page.getByRole('complementary', { name: title });
    await expect(sheet).toHaveAttribute('data-on', 'true');
    await sheet.getByRole('button', { name: 'Add a link' }).click();
    await sheet.getByRole('textbox', { name: 'A link that shows the work' }).fill('https://ebru.ink/');
    await sheet.getByRole('button', { name: 'Add the link' }).click();
    await expect(sheet.locator('ul.pieces > li').first()).toBeVisible({ timeout: 20_000 });
    await fitsTheScreen(page, 'the task panel with its proof');

    await sheet.getByRole('button', { name: 'Hand it in' }).click();
    //with rubric parts not shown yet, ebru asks first; the person hands it in anyway
    const ask = page.getByRole('alertdialog');
    const waiting = page.getByText('Waiting for a check').first();
    await expect(ask.or(waiting).first()).toBeVisible({ timeout: 20_000 });
    if (await ask.isVisible()) await ask.getByRole('button', { name: 'Hand it in anyway' }).click();
    await expect(waiting).toBeVisible({ timeout: 20_000 });
    //the server keeps it as handed in: done by its owner, not yet accepted by a teammate
    await expect
      .poll(async () => {
        const row = await body<{ status: string; accepted: boolean }>(await me.call('GET', `/v1/platform/rows/tasks/${task.$id}`));
        return `${row.status}/${row.accepted}`;
      }, { timeout: 20_000 })
      .toBe('done/false');
    await me.dispose();
    expect(errors).toEqual([]);
  });
});
