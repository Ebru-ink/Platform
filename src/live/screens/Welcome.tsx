import { useEffect, useRef, useState, type RefObject } from 'react';
import { Flower } from '../../brand/Mark.tsx';
import { useApp, useT } from '../../app/store.ts';
import { useInk } from '../../ink/useInk.ts';
import type { Key } from '../../i18n/index.ts';
import { auth } from '../auth.ts';
import { OPEN } from '../config.ts';
import { ApiError } from '../errors.ts';
import { googleButton } from '../google.ts';
import { WelcomeScene } from './welcomeScene.ts';
import './welcome.css';

function problemText(t: ReturnType<typeof useT>, e: ApiError) {
  return e.key ? t(e.key as Key) : e.message || t('error.generic');
}

/** The width of an element, followed as it changes; small changes are ignored so Google's button is not redrawn. */
function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () =>
      setWidth((w) => {
        const next = Math.floor(el.clientWidth);
        return Math.abs(next - w) >= 8 ? next : w;
      });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return width;
}

/**
 * Signing in, without passwords: Google's own account picker (native sign-in, no redirect), or a six-digit code by
 * email. Beside it, the ink: ebru's colours, moving. While ebru is invite-only it says so plainly; visitors can open the
 * sample board instead.
 */
export function Welcome({ problem, onSignedIn }: { problem?: ApiError; onSignedIn: () => Promise<void> }) {
  const t = useT();
  const { lang, setLang } = useApp();
  const canvas = useRef<HTMLCanvasElement>(null);
  useInk(canvas, () => new WelcomeScene(), { scale: 0.8, margin: '0px' });
  const stack = useRef<HTMLDivElement>(null);
  const width = useWidth(stack);
  const google = useRef<HTMLDivElement>(null);
  const [googleState, setGoogleState] = useState<'loading' | 'ready' | 'unavailable' | 'busy'>('loading');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>(problem ? problemText(t, problem) : '');

  // Google's button, in the person's language and as wide as the form. If it cannot load (blocked, offline), the
  // redirect stays available.
  useEffect(() => {
    if (!width) return;
    let disposed = false;
    let button: { dispose(): void } | null = null;
    setGoogleState((s) => (s === 'busy' ? s : 'loading'));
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
          setGoogleState((s) => (s === 'busy' ? s : 'ready'));
        }
      })
      .catch(() => !disposed && setGoogleState('unavailable'));
    return () => {
      disposed = true;
      button?.dispose();
    };
  }, [lang, onSignedIn, t, width]);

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
    <main className="wl">
      <section className="wl-ink" aria-labelledby="wl-title">
        <canvas ref={canvas} className="wl-bath" aria-hidden="true" />
        <a className="wl-mark" href="#/" aria-label="ebru">
          <Flower />
        </a>
        <div className="wl-words">
          <h1 id="wl-title">{t('welcome.title')}</h1>
          <p>{t('welcome.lead')}</p>
        </div>
        <a className="wl-sample" href="#/demo">
          <span className="wl-sample-text">
            <b>{t('welcome.demoTitle')}</b> {t('welcome.demoLead')}
          </span>
          <span className="wl-sample-go">{t('welcome.demo')}</span>
        </a>
      </section>

      <section className="wl-door" aria-labelledby="wl-signin">
        <header className="wl-top">
          {!OPEN && <span className="wl-chip">{t('welcome.early')}</span>}
          <button type="button" className="wl-lang" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
            {t('lang.switch')}
          </button>
        </header>

        <div className="wl-stack" ref={stack}>
          <h2 id="wl-signin">{t('welcome.signIn')}</h2>
          {!OPEN && <p className="wl-note">{t('welcome.mine')}</p>}

          <div className="wl-google" data-state={googleState} aria-busy={googleState === 'loading' || googleState === 'busy'}>
            <div ref={google} className="wl-google-button" />
            {googleState === 'loading' && <span className="wl-google-wait" aria-label={t('welcome.landing')} />}
            {googleState === 'busy' && (
              <p className="wl-status" role="status">
                <span className="lv-spin" aria-hidden="true" /> {t('welcome.landing')}
              </p>
            )}
            {googleState === 'unavailable' && (
              <button type="button" className="wl-button wl-light" onClick={() => auth.googleRedirect()}>
                {t('welcome.google')}
              </button>
            )}
          </div>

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
              <label>
                <span>{t('welcome.email')}</span>
                <input type="email" required autoComplete="email" dir="ltr" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <button type="submit" className="wl-button" disabled={busy || !/\S+@\S+\.\S+/.test(email)} aria-busy={busy}>
                {busy ? <span className="lv-spin" aria-hidden="true" /> : t('welcome.sendCode')}
              </button>
            </form>
          ) : (
            <form
              className="wl-form"
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <p className="wl-note">{t('welcome.codeSent', { email })}</p>
              <label>
                <span>{t('welcome.code')}</span>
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
              <button type="submit" className="wl-button" disabled={busy || code.length !== 6} aria-busy={busy}>
                {busy ? <span className="lv-spin" aria-hidden="true" /> : t('welcome.verify')}
              </button>
              <button
                type="button"
                className="wl-link"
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
            <p className="wl-problem" role="alert">
              {error}
            </p>
          )}

          <footer className="wl-fine">
            {!OPEN && <p>{t('welcome.inviteOnly')}</p>}
            <p>{t('welcome.privacy')}</p>
          </footer>
        </div>
      </section>
    </main>
  );
}
