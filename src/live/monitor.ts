import * as Sentry from '@sentry/react';
import type { Lang } from '../i18n/index.ts';
import { PLATFORM_API } from './config.ts';

/** The build's stamp, set by vite.config.ts. */
declare const __EBRU_BUILD__: string;

/**
 * Sentry for the web app: errors with their path, traces of slow screens, replays of the moments around an error, and a
 * feedback page people open from their menu. Privacy first: every text and every image is masked in replays, no IP or
 * email is sent, and the person is known only by their Appwrite user ID. Development builds send nothing.
 */
const DSN = 'https://51ba12216c0cd1d56689ac2b1beb5fbe@o4512516857069568.ingest.de.sentry.io/4512522741153872';

const env = import.meta.env;
const ON = env.PROD && env.VITE_SENTRY !== 'off';

//emails and long digit runs never leave the page, even inside an error message
const scrub = (text: string) => text.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]').replace(/\d{6,}/g, '[number]');

export function startMonitoring(): void {
  if (!ON) return;
  Sentry.init({
    dsn: DSN,
    environment: env.MODE === 'staging' ? 'staging' : 'production',
    release: env.VITE_RELEASE || `ebru-web@${__EBRU_BUILD__}`,
    //through ebru's own API: browsers and ad blockers that refuse sentry.io (Brave does) still let feedback and errors in
    tunnel: `${PLATFORM_API}/v1/platform/monitor`,
    //no cookies, headers, bodies or query strings: a sign-in secret can never ride along
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: true }),
      Sentry.consoleLoggingIntegration({ levels: ['warn', 'error'] }),
    ],
    tracesSampleRate: 0.2,
    //a screen's trace continues into ebru's API (it accepts sentry-trace and baggage), so a slow screen shows its slow call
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

/** Who is signed in, by ID only, and the language they read ebru in. */
export function identify(userId: string | null, lang: Lang): void {
  if (!ON) return;
  Sentry.setUser(userId ? { id: userId } : null);
  Sentry.setTag('lang', lang);
}

/** The project being looked at, so an issue says where it happened. */
export function inProject(projectId: string | null): void {
  if (!ON) return;
  Sentry.setTag('project', projectId ?? 'none');
}

/** A failure the screen already explained to the person, kept for us when it is the server's fault. */
export function report(error: unknown, where: string): void {
  if (!ON) return;
  Sentry.captureException(error, { tags: { where } });
}

export const monitoring = ON;

/** The largest screenshot a person may attach to their feedback. */
export const SHOT_LIMIT = 5 * 1024 * 1024;

/**
 * Sends what the person wrote on the feedback page, with their screenshot if they chose one and the masked replay of
 * the last moments, linked to the last error they met. Resolves only when Sentry has accepted it; rejects otherwise.
 */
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
