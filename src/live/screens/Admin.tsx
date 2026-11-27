import { useEffect, useState } from 'react';
import { Flower } from '../../brand/Mark.tsx';
import { useT } from '../../app/store.ts';
import type { Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { projects } from '../services.ts';

type Request = Awaited<ReturnType<typeof projects.openRequests>>['requests'][number];

/** ebru's admins invite people while ebru is invite-only, and answer the requests teammates send. */
export function Admin({ user }: { user: User }) {
  const t = useT();
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ text: string; tone: 'good' | 'bad' } | null>(null);
  const admin = user.labels?.includes('admin');

  const load = () =>
    projects
      .openRequests()
      .then((r) => setRequests(r.requests))
      .catch((e) => {
        setRequests([]);
        setMessage({ text: ApiError.from(e).message, tone: 'bad' });
      });

  useEffect(() => {
    if (admin) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin]);

  const run = async (what: string, job: () => Promise<unknown>, done: string) => {
    setBusy(what);
    setMessage(null);
    try {
      await job();
      setMessage({ text: done, tone: 'good' });
      await load();
    } catch (e) {
      const err = ApiError.from(e);
      setMessage({ text: err.key ? t(err.key as Key) : err.message, tone: 'bad' });
    }
    setBusy('');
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
              void run('invite', () => projects.adminInvite({ email, name: name || undefined }), t('admin.invited', { email })).then(() => {
                setEmail('');
                setName('');
              });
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
            <button type="submit" className="lv-button" disabled={busy !== '' || !/\S+@\S+\.\S+/.test(email)} aria-busy={busy === 'invite'}>
              {t('admin.invite')}
            </button>
          </form>
          {message && (
            <p className={message.tone === 'good' ? 'lv-good' : 'lv-problem'} role="status">
              {message.text}
            </p>
          )}
          <section className="lv-card">
            <h2>{t('admin.requests')}</h2>
            {requests === null ? (
              <span className="lv-spin" aria-hidden="true" />
            ) : requests.length === 0 ? (
              <p className="lv-quiet">{t('admin.none')}</p>
            ) : (
              <ul className="lv-members">
                {requests.map((r) => (
                  <li key={r.$id}>
                    <span>
                      <b>{r.name || r.email}</b> <em dir="ltr">{r.email}</em>
                      {r.note && <small>{r.note}</small>}
                    </span>
                    <span className="lv-member-act">
                      <button type="button" className="lv-button" disabled={busy !== ''} onClick={() => void run(r.$id, () => projects.adminInvite({ email: r.email, name: r.name || undefined, project: r.project || undefined, request: r.$id }), t('admin.invited', { email: r.email }))}>
                        {t('admin.accept')}
                      </button>
                      <button type="button" className="lv-link lv-danger" disabled={busy !== ''} onClick={() => void run(r.$id, () => projects.decline(r.$id), t('live.moveDismissed'))}>
                        {t('admin.decline')}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
