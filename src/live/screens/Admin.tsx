import { useState } from 'react';
import { Flower } from '../../brand/Mark.tsx';
import { useT } from '../../app/store.ts';
import type { Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { projects } from '../services.ts';

/** While ebru is invite-only, every invitation comes from here: only ebru's admins (the team that builds it) send them. */
export function Admin({ user }: { user: User }) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'good' | 'bad' } | null>(null);
  const admin = user.labels?.includes('admin');

  const invite = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await projects.adminInvite({ email, name: name || undefined });
      setMessage({ text: t('admin.invited', { email }), tone: 'good' });
      setEmail('');
      setName('');
    } catch (e) {
      const err = ApiError.from(e);
      setMessage({ text: err.key ? t(err.key as Key) : err.message, tone: 'bad' });
    }
    setBusy(false);
  };

  return (
    <main className="lv-page">
      <header className="lv-bar">
        <a className="lv-mark" href="#/" aria-label="ebru">
          <Flower />
        </a>
        <a className="lv-link" href="#/">
          {t('top.projects')}
        </a>
      </header>
      <section className="lv-head">
        <h1>{t('admin.title')}</h1>
      </section>
      {!admin ? (
        <p className="lv-problem">{t('admin.only')}</p>
      ) : (
        <>
          <form
            className="lv-card lv-form"
            onSubmit={(e) => {
              e.preventDefault();
              void invite();
            }}
          >
            <h2>{t('admin.inviteTitle')}</h2>
            <div className="lv-row">
              <label>
                <span>{t('admin.email')}</span>
                <input type="email" required dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label>
                <span>{t('admin.name')}</span>
                <input dir="auto" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
            </div>
            <button type="submit" className="lv-button" disabled={busy || !/\S+@\S+\.\S+/.test(email)} aria-busy={busy}>
              {busy ? <span className="lv-spin" aria-hidden="true" /> : t('admin.invite')}
            </button>
          </form>
          {message && (
            <p className={message.tone === 'good' ? 'lv-good' : 'lv-problem'} role="status">
              {message.text}
            </p>
          )}
        </>
      )}
    </main>
  );
}
