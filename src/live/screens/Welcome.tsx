import { useRef, useState } from 'react';
import { Flower } from '../../brand/Mark.tsx';
import { useApp, useT } from '../../app/store.ts';
import { Button } from '../../app/ui.tsx';
import { useInk } from '../../ink/useInk.ts';
import type { Key } from '../../i18n/index.ts';
import { LINKS } from '../../links.ts';
import { auth } from '../auth.ts';
import { OPEN } from '../config.ts';
import { ApiError } from '../errors.ts';
import { shellSignsIn, signInThroughShell } from '../shell.ts';
import { WelcomeScene } from './welcomeScene.ts';
import './welcome.css';

function problemText(t: ReturnType<typeof useT>, e: ApiError) {
  return e.key ? t(e.key as Key) : e.message || t('error.generic');
}

/** Google's "G", as Google's sign-in guidelines draw it. */
function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/**
 * Signing in, without passwords: ebru's own Google button, or a six-digit code by email. Beside it, the ink: ebru's
 * colours, moving. Someone arriving from an invitation is greeted as invited. While ebru is invite-only it says so
 * once, plainly, with the way to ask for access; visitors can open the sample board instead.
 */
export function Welcome({ problem, invited, onSignedIn }: { problem?: ApiError; invited?: boolean; onSignedIn: () => Promise<void> }) {
  const t = useT();
  const { lang, setLang } = useApp();
  const canvas = useRef<HTMLCanvasElement>(null);
  useInk(canvas, () => new WelcomeScene(), { scale: 0.8, margin: '0px' });
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'' | 'google' | 'send' | 'verify'>('');
  const [error, setError] = useState<string>(problem ? problemText(t, problem) : '');
  const [closed, setClosed] = useState(false);

  const google = async () => {
    setBusy('google');
    setError('');
    setClosed(false);
    // Inside ebru's own app the app signs in natively; a browser goes to Google and comes back.
    if (!shellSignsIn) return auth.google();
    try {
      if (await signInThroughShell(lang)) await onSignedIn();
      else {
        //the person closed the native sign-in: say so, calmly
        setClosed(true);
        setBusy('');
      }
    } catch (e) {
      setError(problemText(t, ApiError.from(e)));
      setBusy('');
    }
  };

  const sendCode = async () => {
    setBusy('send');
    setError('');
    setClosed(false);
    try {
      setUserId(await auth.sendCode(email));
    } catch (e) {
      setError(problemText(t, ApiError.from(e)));
    }
    setBusy('');
  };

  const verify = async () => {
    if (!userId) return;
    setBusy('verify');
    setError('');
    setClosed(false);
    try {
      await auth.verifyCode(userId, code);
      await onSignedIn();
    } catch (e) {
      setError(problemText(t, ApiError.from(e)));
      setBusy('');
    }
  };

  return (
    <main className="wl">
      <section className="wl-ink" aria-labelledby="wl-title">
        <canvas ref={canvas} className="wl-bath" aria-hidden="true" />
        <a className="wl-mark" href={LINKS.site} aria-label={t('rail.site')}>
          <Flower />
        </a>
        <div className="wl-words">
          <h1 id="wl-title">{t('welcome.title')}</h1>
          <p>{t('welcome.lead')}</p>
        </div>
      </section>

      <section className="wl-door" aria-labelledby="wl-signin">
        <header className="wl-top">
          <button type="button" className="wl-lang" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
            {t('lang.switch')}
          </button>
        </header>

        <div className="wl-stack">
          <div className="wl-head">
            {invited && <p className="eyebrow">{t('welcome.invitedEyebrow')}</p>}
            <h2 id="wl-signin">{invited ? t('welcome.invitedTitle') : t('welcome.signIn')}</h2>
            <p className="wl-lead">{invited ? t('welcome.invitedLead') : t('welcome.signInLead')}</p>
          </div>

          <button type="button" className="wl-google" onClick={() => void google()} disabled={busy !== ''} aria-busy={busy === 'google' || undefined}>
            <GoogleG />
            <span>{t('welcome.google')}</span>
          </button>

          {closed && (
            <p className="inline-note" role="status">
              {t('welcome.googleClosed')}
            </p>
          )}

          <p className="wl-or">
            <span>{t('welcome.or')}</span>
          </p>

          {!userId ? (
            <form
              className="wl-form"
              onSubmit={(e) => {
                e.preventDefault();
                void sendCode();
              }}
            >
              <label className="field">
                <span className="field-label">{t('welcome.email')}</span>
                <input type="email" required autoComplete="email" dir="ltr" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <Button type="submit" tone="secondary" className="wl-wide" busy={busy === 'send'} disabled={busy !== '' || !/\S+@\S+\.\S+/.test(email)}>
                {t('welcome.sendCode')}
              </Button>
            </form>
          ) : (
            <form
              className="wl-form"
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <p className="wl-sent" role="status">
                {t('welcome.codeSent', { email })}
              </p>
              <label className="field">
                <span className="field-label">{t('welcome.code')}</span>
                <input
                  className="wl-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  dir="ltr"
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              </label>
              <Button type="submit" className="wl-wide" busy={busy === 'verify'} disabled={code.length !== 6}>
                {t('welcome.verify')}
              </Button>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setUserId(null);
                  setCode('');
                }}
              >
                {t('welcome.otherEmail')}
              </button>
            </form>
          )}

          {error && (
            <p className="inline-note" data-tone="bad" role="alert">
              {error}
            </p>
          )}

          <ul className="wl-fine">
            <li>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="5" y="10.5" width="14" height="9.5" rx="2.5" />
                <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
              </svg>
              <span>
                {t('welcome.privacy')}{' '}
                <a href={`${LINKS.site}privacy`} className="wl-link">
                  {t('welcome.privacyLink')}
                </a>
                {' · '}
                <a href={`${LINKS.site}terms`} className="wl-link">
                  {t('welcome.termsLink')}
                </a>
              </span>
            </li>
            {!OPEN && (
              <li>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
                  <path d="m4.5 7 7.5 6 7.5-6" />
                </svg>
                <span>
                  {t('welcome.inviteOnly')}{' '}
                  <a href={`${LINKS.site}request-access`} className="wl-link">
                    {t('welcome.request')}
                  </a>
                </span>
              </li>
            )}
          </ul>
        </div>
      </section>
    </main>
  );
}
