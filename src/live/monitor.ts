import * as Sentry from '@sentry/react';
import type { Lang } from '../i18n/index.ts';

/**
 * Sentry for the web app: errors with their path, traces of slow screens, replays of the moments around an error, and a
 * feedback form people open from their menu. Privacy first: every text and every image is masked in replays, no IP or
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
    release: env.VITE_RELEASE || undefined,
    //no cookies, headers, bodies or query strings: a sign-in secret can never ride along
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: true }),
      Sentry.feedbackIntegration({
        autoInject: false,
        colorScheme: 'dark',
        showBranding: false,
        enableScreenshot: true,
        themeDark: { background: '#12121a', foreground: '#f4ece0', accentBackground: '#f4ece0', accentForeground: '#08080d', border: '1px solid rgb(244 236 224 / 18%)' },
      }),
      Sentry.consoleLoggingIntegration({ levels: ['warn', 'error'] }),
    ],
    tracesSampleRate: 0.2,
    //Appwrite's CORS rules decide which headers it takes, so traces stay in the browser
    tracePropagationTargets: [],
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

const FORM = {
  en: {
    formTitle: 'Tell us what happened',
    nameLabel: 'Name',
    emailLabel: 'Email',
    messageLabel: 'What happened, or what would make ebru better?',
    messagePlaceholder: 'A sentence or two is enough.',
    submitButtonLabel: 'Send',
    cancelButtonLabel: 'Cancel',
    addScreenshotButtonLabel: 'Add a screenshot',
    removeScreenshotButtonLabel: 'Remove the screenshot',
    successMessageText: 'Thank you. We read every message.',
    isRequiredLabel: '(required)',
  },
  ar: {
    formTitle: 'أخبرنا بما حدث',
    nameLabel: 'الاسم',
    emailLabel: 'البريد',
    messageLabel: 'ماذا حدث، أو ما الذي يجعل ebru أفضل؟',
    messagePlaceholder: 'تكفي جملة أو اثنتان.',
    submitButtonLabel: 'إرسال',
    cancelButtonLabel: 'إلغاء',
    addScreenshotButtonLabel: 'أضف لقطة شاشة',
    removeScreenshotButtonLabel: 'احذف لقطة الشاشة',
    successMessageText: 'شكرًا لك. نقرأ كل رسالة.',
    isRequiredLabel: '(مطلوب)',
  },
} as const;

/**
 * Opens Sentry's feedback form in the person's language, with ebru's colours. It sends nothing about them beyond their
 * user ID and what they write; the replay of the last moments is masked. Returns false when feedback is off (dev).
 */
export async function openFeedback(lang: Lang): Promise<boolean> {
  const feedback = ON ? Sentry.getFeedback() : undefined;
  if (!feedback) return false;
  const form = await feedback.createForm({
    ...FORM[lang],
    showName: false,
    showEmail: false,
  });
  form.appendToDom();
  form.open();
  return true;
}

export const ErrorBoundary = Sentry.ErrorBoundary;
