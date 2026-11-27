import { useState } from 'react';
import { useT } from '../../app/store.ts';
import type { Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { projects } from '../services.ts';
import { Shell } from './Shell.tsx';

/** While ebru is invite-only, every invitation comes from here: only ebru's admins (the team that builds it) send them. */
export function Admin({ user, onSignOut }: { user: User; onSignOut: () => Promise<void> }) {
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
    <Shell user={user} place="admin" onSignOut={() => void onSignOut()}>
      <div className="lv-content lv-narrow">
      <section className="lv-say">
        <h1 className="room-title">{t('admin.title')}</h1>
        <p>{t('admin.lead')}</p>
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
      </div>
    </Shell>
  );
}
