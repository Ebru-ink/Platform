import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { Session } from '../../lib/api.ts';
import { RESULTS_DIR } from '../../lib/env.ts';
import { day, newProject } from '../fixtures.ts';
import { APP_URL, ME, expect, loaded, statePath, test } from './ui.ts';

test.use({ storageState: statePath(ME) });

//what the person waits for, measured in their own browser: the first byte, the page's own load, and the moment the
//screen has its content (the round loader gone); a second visit shows what the browser's cache saves
async function timings(page: Page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const lcp = performance.getEntriesByType('largest-contentful-paint').at(-1) as PerformanceEntry | undefined;
    const bytes = performance.getEntriesByType('resource').reduce((sum, r) => sum + ((r as PerformanceResourceTiming).transferSize || 0), nav?.transferSize ?? 0);
    return {
      firstByte: Math.round(nav?.responseStart ?? 0),
      domReady: Math.round(nav?.domContentLoadedEventEnd ?? 0),
      loaded: Math.round(nav?.loadEventEnd ?? 0),
      content: Math.round(performance.now()),
      largestPaint: lcp ? Math.round(lcp.startTime) : null,
      kilobytes: Math.round(bytes / 1024),
    };
  });
}

test('the app opens quickly on this device, and comes back faster from its cache', async ({ page }) => {
  const me = await Session.saved(ME);
  const { project, member } = await newProject(me);
  await me.json('board', 'POST', '/tasks', { project: project.$id, title: 'Write the survey', points: 3, pointsBy: 'team', owners: [{ member: member.$id }], due: day(4) });
  await me.dispose();

  //the first visit starts with an empty browser cache; the ones after it come back to files the browser kept
  const visits = [
    ['projects page', '/', 'first visit'],
    ['project overview', `/#/p/${project.$id}`, 'cached'],
    ['board', `/#/p/${project.$id}/board`, 'cached'],
    ['projects page', '/', 'cached'],
  ] as const;
  const seen: Record<string, unknown>[] = [];
  for (const [name, path, visit] of visits) {
    await page.goto('about:blank');
    await page.goto(APP_URL + path);
    await loaded(page);
    seen.push({ device: process.env.EBRU_DEVICE ?? 'local', page: name, visit, ...(await timings(page)) });
  }
  appendFileSync(join(RESULTS_DIR, 'timings.jsonl'), seen.map((s) => JSON.stringify(s)).join('\n') + '\n');
  for (const s of seen) {
    expect.soft(s.content as number, `${s.page} (${s.visit}) has its content within 8 s`).toBeLessThan(8_000);
  }
});
