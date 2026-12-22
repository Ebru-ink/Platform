import * as Sentry from '@sentry/react';
import type { Lang } from '../i18n/index.ts';
import { PLATFORM_API } from './config.ts';

// build id injected by vite.config.ts
declare const __EBRU_BUILD__: string;

// sentry monitoring with masked replays and id-only user tagging (prod only)
const DSN = 'https://51ba12216c0cd1d56689ac2b1beb5fbe@o4512516857069568.ingest.de.sentry.io/4512522741153872';

const env = import.meta.env;
const ON = env.PROD && env.VITE_SENTRY !== 'off';

// scrub emails and long numeric runs from outgoing text
const scrub = (text: string) => text.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]').replace(/\d{6,}/g, '[number]');

export function startMonitoring(): void {
  if (!ON) return;
  Sentry.init({
    dsn: DSN,
    environment: env.MODE === 'staging' ? 'staging' : 'production',
    release: env.VITE_RELEASE || `ebru-web@${__EBRU_BUILD__}`,
    // proxy through ebru api to avoid ad-blocker drops
    tunnel: `${PLATFORM_API}/v1/platform/monitor`,
    // strip cookies, headers, bodies, and query params
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: true }),
      Sentry.consoleLoggingIntegration({ levels: ['warn', 'error'] }),
    ],
    tracesSampleRate: 0.2,
    // propagate trace headers to ebru api
    tracePropagationTargets: [PLATFORM_API],
    replaysSessionSampleRate: 0.02,
    replaysOnErrorSampleRate: 1,
    ignoreErrors: ['ResizeObserver loop', 'Failed to fetch dynamically imported module'],
    beforeSend(event) {
      if (event.message) event.message = scrub(event.message);
      for (const ex of event.exception?.values ?? []) if (ex.value) ex.value = scrub(ex.value);
      return event;
    },
    beforeBreadcrumb(crumb) {
      if (crumb.message) crumb.message = scrub(crumb.message);
      return crumb;
    },
  });
}

// set sentry user id and lang tag
export function identify(userId: string | null, lang: Lang): void {
  if (!ON) return;
  Sentry.setUser(userId ? { id: userId } : null);
  Sentry.setTag('lang', lang);
}

// tag active project id in sentry
export function inProject(projectId: string | null): void {
  if (!ON) return;
  Sentry.setTag('project', projectId ?? 'none');
}

// report caught server-side errors to sentry
export function report(error: unknown, where: string): void {
  if (!ON) return;
  Sentry.captureException(error, { tags: { where } });
}

export const monitoring = ON;

// max feedback screenshot size (5mb)
export const SHOT_LIMIT = 5 * 1024 * 1024;

// submit user feedback and optional screenshot to sentry with replay
export async function sendFeedback(message: string, screenshot?: File): Promise<void> {
  if (!ON) throw new Error('feedback_off');
  const attachments = screenshot
    ? [{ filename: screenshot.name || 'screenshot.png', data: new Uint8Array(await screenshot.arrayBuffer()), contentType: screenshot.type || 'image/png' }]
    : undefined;
  await Sentry.sendFeedback(
    { message, source: 'feedback-page', url: location.origin + location.pathname + location.hash, associatedEventId: Sentry.lastEventId() },
    { includeReplay: true, attachments },
  );
}
export const ErrorBoundary = Sentry.ErrorBoundary;
