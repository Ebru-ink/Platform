import { useCallback, useEffect, useState } from 'react';
import { useApp, useT } from '../../app/store.ts';
import { Avatar, Badge, Button, Field, Progress, Skeleton } from '../../app/ui.tsx';
import { formatDay, type Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { projects, type AccessRequest, type Account } from '../services.ts';

function message(t: ReturnType<typeof useT>, e: unknown) {
  const err = ApiError.from(e);
  return err.key ? t(err.key as Key) : err.message;
}

/**
 * ebru's admins run ebru from here: the access requests from the website, everybody's access to ebru's own AI (to stay
 * within the budget), and an invitation to anyone. Every list loads more on request.
 */
export function AdminPage({ user }: { user: User }) {
  const t = useT();
  const admin = user.labels?.includes('admin');
  if (!admin) {
    return (
      <div className="page page-center">
        <div className="notice" role="alert">
          <h1>{t('admin.onlyTitle')}</h1>
          <p>{t('admin.only')}</p>
          <a className="btn btn-secondary" href="#/">
            <span className="btn-label">{t('live.back')}</span>
          </a>
        </div>
      </div>
    );
  }
  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">{t('admin.eyebrow')}</p>
        <h1 className="page-title">{t('admin.title')}</h1>
        <p className="page-lead">{t('admin.lead')}</p>
      </header>
      <Requests />
      <People />
      <InviteAnyone />
    </div>
  );
}

function Requests() {
  const t = useT();
  const { lang } = useApp();
  const [status, setStatus] = useState<AccessRequest['status']>('open');
  const [rows, setRows] = useState<AccessRequest[] | null>(null);
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState<Record<string, 'invite' | 'decline'>>({});
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState('');

  const load = useCallback(
    async (after = '') => {
      setProblem('');
      try {
        const page = await projects.requests(status, after);
        setRows((r) => (after && r ? [...r, ...page.requests] : page.requests));
        setNext(page.next);
      } catch (e) {
        setProblem(message(t, e));
        setRows((r) => r ?? []);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [status],
  );
  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  const answer = async (r: AccessRequest, kind: 'invite' | 'decline') => {
    setBusy((b) => ({ ...b, [r.$id]: kind }));
    try {
      if (kind === 'invite') await projects.adminInvite({ email: r.email, name: r.name, request: r.$id, lang: r.lang ?? lang });
      else await projects.decline(r.$id);
      setRows((list) => list?.filter((x) => x.$id !== r.$id) ?? null);
    } catch (e) {
      setProblem(message(t, e));
    }
    setBusy((b) => {
      const n = { ...b };
      delete n[r.$id];
      return n;
    });
  };

  return (
    <section className="card section" aria-labelledby="req-title">
      <div className="section-head">
        <h2 id="req-title">{t('admin.requests')}</h2>
        <div className="toggles" role="group" aria-label={t('admin.requests')}>
          {(['open', 'invited', 'declined'] as const).map((s) => (
            <button key={s} type="button" className="toggle" aria-pressed={status === s} onClick={() => setStatus(s)}>
              {t(`admin.status.${s}` as Key)}
            </button>
          ))}
        </div>
      </div>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      {rows === null ? (
        <>
          <Progress />
          <Skeleton h={64} r={14} />
        </>
      ) : rows.length === 0 ? (
        <p className="quiet">{t(`admin.none.${status}` as Key)}</p>
      ) : (
        <ul className="rows">
          {rows.map((r) => (
            <li key={r.$id} className="row-item">
              <Avatar name={r.name} size={38} />
              <span className="row-words">
                <b dir="auto">{r.name}</b>
                <small dir="ltr">{r.email}</small>
                <small dir="auto">
                  {[r.school, r.team ? t('admin.teamOf', { n: r.team }) : '', formatDay(lang, r.$createdAt.slice(0, 10))].filter(Boolean).join(' · ')}
                </small>
                {r.why && (
                  <q dir="auto" className="row-quote">
                    {r.why}
                  </q>
                )}
              </span>
              {status === 'open' && (
                <span className="row-act">
                  <Button tone="secondary" small busy={busy[r.$id] === 'decline'} disabled={Boolean(busy[r.$id])} onClick={() => void answer(r, 'decline')}>
                    {t('admin.decline')}
                  </Button>
                  <Button small busy={busy[r.$id] === 'invite'} disabled={Boolean(busy[r.$id])} onClick={() => void answer(r, 'invite')}>
                    {t('admin.invite')}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {next && (
        <Button
          tone="secondary"
          busy={more}
          onClick={() => {
            setMore(true);
            void load(next).finally(() => setMore(false));
          }}
        >
          {t('list.more')}
        </Button>
      )}
    </section>
  );
}

function People() {
  const t = useT();
  const [rows, setRows] = useState<Account[] | null>(null);
  const [next, setNext] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<Record<string, true>>({});
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState('');

  const load = useCallback(
    async (after = '') => {
      setProblem('');
      try {
        const page = await projects.accounts(after, query);
        setRows((r) => (after && r ? [...r, ...page.people] : page.people));
        setNext(page.next);
      } catch (e) {
        setProblem(message(t, e));
        setRows((r) => r ?? []);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query],
  );
  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  const flip = async (a: Account) => {
    setBusy((b) => ({ ...b, [a.id]: true }));
    try {
      const updated = await projects.setAI(a.id, !a.ai);
      setRows((list) => list?.map((x) => (x.id === a.id ? updated : x)) ?? null);
    } catch (e) {
      setProblem(message(t, e));
    }
    setBusy((b) => {
      const n = { ...b };
      delete n[a.id];
      return n;
    });
  };

  return (
    <section className="card section" aria-labelledby="people-ai">
      <div className="section-head">
        <h2 id="people-ai">{t('admin.people')}</h2>
        <form
          className="search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
        >
          <input type="search" dir="auto" placeholder={t('admin.search')} aria-label={t('admin.search')} value={search} maxLength={80} onChange={(e) => setSearch(e.target.value)} />
        </form>
      </div>
      <p className="section-lead">{t('admin.peopleLead')}</p>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      {rows === null ? (
        <>
          <Progress />
          <Skeleton h={56} r={14} />
        </>
      ) : rows.length === 0 ? (
        <p className="quiet">{t('admin.nobody')}</p>
      ) : (
        <ul className="rows">
          {rows.map((a) => (
            <li key={a.id} className="row-item">
              <Avatar name={a.name || a.email} size={38} />
              <span className="row-words">
                <b dir="auto">
                  {a.name || a.email}
                  {a.admin && <Badge tone="info">{t('admin.isAdmin')}</Badge>}
                  {!a.signedIn && <Badge tone="warn">{t('team.pending')}</Badge>}
                </b>
                <small dir="ltr">{a.email}</small>
              </span>
              <label className="switch-row switch-compact" aria-busy={busy[a.id] || undefined}>
                <input type="checkbox" checked={a.ai} disabled={Boolean(busy[a.id])} onChange={() => void flip(a)} />
                <span className="switch" aria-hidden="true" />
                <span>{a.ai ? t('admin.aiOn') : t('admin.aiOff')}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <Button
          tone="secondary"
          busy={more}
          onClick={() => {
            setMore(true);
            void load(next).finally(() => setMore(false));
          }}
        >
          {t('list.more')}
        </Button>
      )}
    </section>
  );
}

function InviteAnyone() {
  const t = useT();
  const { lang } = useApp();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'warn' | 'bad'; text: string } | null>(null);
  const invite = async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await projects.adminInvite({ email: email.trim(), name: name.trim() || undefined, lang });
      setNote(res.emailed === false ? { tone: 'warn', text: t('team.noEmail', { email: email.trim() }) } : { tone: 'good', text: t('admin.invited', { email: email.trim() }) });
      setEmail('');
      setName('');
    } catch (e) {
      setNote({ tone: 'bad', text: message(t, e) });
    }
    setBusy(false);
  };
  return (
    <form
      className="card section form"
      onSubmit={(e) => {
        e.preventDefault();
        void invite();
      }}
    >
      <h2>{t('admin.inviteTitle')}</h2>
      <p className="section-lead">{t('admin.inviteLead')}</p>
      <div className="form-row">
        <Field label={t('team.email')}>
          <input type="email" required dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('team.name')} optional={t('new.optional')}>
          <input dir="auto" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
      {note && (
        <p className="inline-note" data-tone={note.tone} role="status">
          {note.text}
        </p>
      )}
      <div className="form-act">
        <Button type="submit" busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())}>
          {t('admin.invite')}
        </Button>
      </div>
    </form>
  );
}
