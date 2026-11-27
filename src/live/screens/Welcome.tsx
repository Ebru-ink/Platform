import { useEffect, useRef, useState } from 'react';
import { Flower } from '../../brand/Mark.tsx';
import { useApp, useT } from '../../app/store.ts';
import { auth } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { googleButton } from '../google.ts';
import type { Key } from '../../i18n/index.ts';

function problemText(t: ReturnType<typeof useT>, e: ApiError) {
  return e.key ? t(e.key as Key) : e.message || t('error.generic');
}

/**
 * Signing in, without passwords: Google's own account picker (native sign-in, no redirect), or a six-digit code by
 * email. ebru is invite-only for now, and says so plainly. Visitors can open the sample board instead.
 */
export function Welcome({ problem, onSignedIn }: { problem?: ApiError; onSignedIn: () => Promise<void> }) {
  const t = useT();
  const { lang, setLang } = useApp();
  const google = useRef<HTMLDivElement>(null);
  const [googleState, setGoogleState] = useState<'loading' | 'ready' | 'unavailable' | 'busy'>('loading');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>(problem ? problemText(t, problem) : '');

  // Google's button, in the person's language. If it cannot load (blocked, offline), the redirect stays available.
  useEffect(() => {
    let disposed = false;
    let button: { dispose(): void } | null = null;
    setGoogleState('loading');
    googleButton(google.current!, lang, (idToken) => {
      setGoogleState('busy');
      setError('');
      auth
        .googleToken(idToken)
        .then(onSignedIn)
        .catch((e) => {
          setError(problemText(t, ApiError.from(e)));
          setGoogleState('ready');
        });
    })
      .then((b) => {
        if (disposed) b.dispose();
        else {
          button = b;
          setGoogleState('ready');
        }
      })
      .catch(() => !disposed && setGoogleState('unavailable'));
    return () => {
      disposed = true;
      button?.dispose();
    };
  }, [lang, onSignedIn, t]);

  const sendCode = async () => {
    setBusy(true);
    setError('');
    try {
      setUserId(await auth.sendCode(email));
    } catch (e) {
      setError(problemText(t, ApiError.from(e)));
    }
    setBusy(false);
  };

  const verify = async () => {
    if (!userId) return;
    setBusy(true);
    setError('');
    try {
      await auth.verifyCode(userId, code);
      await onSignedIn();
    } catch (e) {
      setError(problemText(t, ApiError.from(e)));
      setBusy(false);
    }
  };

  return (
    <main className="lv-welcome">
      <header className="lv-bar">
        <a className="lv-mark" href="#/" aria-label="ebru">
          <Flower />
        </a>
        <button type="button" className="lv-lang" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
          {t('lang.switch')}
        </button>
      </header>
      <section className="lv-hello">
        <h1>{t('welcome.title')}</h1>
        <p>{t('welcome.lead')}</p>
      </section>
      <section className="lv-card lv-signin" aria-labelledby="signin">
        <h2 id="signin">{t('welcome.signIn')}</h2>
        <div className="lv-google" data-state={googleState}>
          <div ref={google} className="lv-google-button" />
          {googleState === 'loading' && <span className="lv-spin" aria-label={t('welcome.landing')} />}
          {googleState === 'busy' && (
            <p className="lv-quiet" role="status">
              <span className="lv-spin" aria-hidden="true" /> {t('welcome.landing')}
            </p>
          )}
          {googleState === 'unavailable' && (
            <button type="button" className="lv-button lv-outline" onClick={() => auth.googleRedirect()}>
              {t('welcome.google')}
            </button>
          )}
        </div>
        <p className="lv-or">
          <span>{t('welcome.or')}</span>
        </p>
        {!userId ? (
          <form
            className="lv-form"
            onSubmit={(e) => {
              e.preventDefault();
              void sendCode();
            }}
          >
            <label>
              <span>{t('welcome.email')}</span>
              <input type="email" required autoComplete="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button type="submit" className="lv-button" disabled={busy || !/\S+@\S+\.\S+/.test(email)} aria-busy={busy}>
              {busy ? <span className="lv-spin" aria-hidden="true" /> : t('welcome.sendCode')}
            </button>
          </form>
        ) : (
          <form
            className="lv-form"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <p className="lv-quiet">{t('welcome.codeSent', { email })}</p>
            <label>
              <span>{t('welcome.code')}</span>
              <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required dir="ltr" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </label>
            <button type="submit" className="lv-button" disabled={busy || code.length !== 6} aria-busy={busy}>
              {busy ? <span className="lv-spin" aria-hidden="true" /> : t('welcome.verify')}
            </button>
            <button
              type="button"
              className="lv-link"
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
          <p className="lv-problem" role="alert">
            {error}
          </p>
        )}
        <p className="lv-quiet">{t('welcome.inviteOnly')}</p>
        <p className="lv-quiet">{t('welcome.privacy')}</p>
      </section>
      <section className="lv-card lv-demo">
        <h2>{t('welcome.demoTitle')}</h2>
        <p>{t('welcome.demoLead')}</p>
        <a className="lv-button lv-outline" href="#/demo">
          {t('welcome.demo')}
        </a>
      </section>
    </main>
  );
}
