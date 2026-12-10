import { Session } from '../../lib/api.ts';
import { body, day, newProject } from '../fixtures.ts';
import { expect, fitsTheScreen, loaded, ME, openRoom, press, statePath, test, watchErrors } from './ui.ts';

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

    await press(page.getByRole('button', { name: 'Start', exact: true }));
    await expect(page.locator('.kb-col[data-col="doing"]').getByText(title)).toBeVisible({ timeout: 20_000 });
    await press(page.getByRole('button', { name: 'Hand in', exact: true }));
    const sheet = page.getByRole('complementary', { name: title });
    await expect(sheet).toHaveAttribute('data-on', 'true');
    //with no proof yet, the panel opens its link field at once instead of an "Add a link" button
    const link = sheet.getByRole('textbox', { name: 'A link that shows the work' });
    await expect(link).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Add a link' })).toHaveCount(0);
    await link.fill('https://ebru.ink/');
    await press(sheet.getByRole('button', { name: 'Add the link' }));
    await expect(sheet.locator('ul.pieces > li').first()).toBeVisible({ timeout: 20_000 });
    await fitsTheScreen(page, 'the task panel with its proof');

    await press(sheet.getByRole('button', { name: 'Hand it in' }));
    //with rubric parts not shown yet, ebru asks first; the person hands it in anyway
    const ask = page.getByRole('alertdialog');
    const waiting = page.getByText('Waiting for a check').first();
    await expect(ask.or(waiting).first()).toBeVisible({ timeout: 20_000 });
    if (await ask.isVisible()) await press(ask.getByRole('button', { name: 'Hand it in anyway' }));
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
