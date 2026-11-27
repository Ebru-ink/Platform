import { useEffect, useState, type ReactNode } from 'react';
import type { Models } from 'appwrite';
import { useApp, usePeople, useT, useTeam } from '../../app/store.ts';
import type { Key } from '../../i18n/index.ts';
import { MAX_MEMBERS } from '../config.ts';
import { ApiError } from '../errors.ts';
import { goTo } from '../routes.ts';
import { projects } from '../services.ts';

const INKS = ['blue', 'verm', 'saff', 'pink', 'teal'] as const;

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="lv-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lv-card lv-wide">
        <header className="lv-dialog-head">
          <h2>{title}</h2>
          <button type="button" className="lv-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

/** The team: who is in, who was invited, owners; inviting by email; and the person's own details in this project. */
export function TeamDialog({ project, userId, onClose }: { project: string; userId: string; onClose: () => void }) {
  const t = useT();
  const { live, say } = useApp();
  const people = usePeople();
  const team = useTeam();
  const [members, setMembers] = useState<Models.Membership[] | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [askAdmins, setAskAdmins] = useState(false);
  const owner = live?.owner ?? false;
  const me = team.members.find((m) => m.id === live?.me);
  const myInk = people.find((p) => p.id === live?.me)?.ink ?? 'blue';
  const [mine, setMine] = useState({ name: me?.name ?? '', first: me?.first ?? '', skills: (me?.skills ?? []).join(', '), capacity: me?.capacity ?? 2, ink: myInk });

  const load = () =>
    projects
      .memberships(project)
      .then(setMembers)
      .catch((e) => setProblem(ApiError.from(e).message));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  const run = async (what: string, job: () => Promise<unknown>, done?: string) => {
    setBusy(what);
    setProblem('');
    try {
      await job();
      if (done) say(done, 'good');
      await load();
    } catch (e) {
      const err = ApiError.from(e);
      if (what === 'invite' && (err.code === 'invite_only' || err.code === 'user_count_exceeded')) setAskAdmins(true);
      else setProblem(err.key ? t(err.key as Key) : err.message);
    }
    setBusy('');
  };

  const full = (members?.length ?? 0) >= MAX_MEMBERS;
  return (
    <Dialog title={t('team.title')} onClose={onClose}>
      {members === null ? (
        <p className="lv-quiet" role="status">
          <span className="lv-spin" aria-hidden="true" />
        </p>
      ) : (
        <ul className="lv-members">
          {members.map((m) => (
            <li key={m.$id}>
              <span>
                <b>{m.userName || m.userEmail}</b>
                {m.userId === userId && <em> ({t('team.you')})</em>}
                {m.roles.includes('owner') && <em> · {t('team.owner')}</em>}
                {!m.confirm && <em> · {t('team.pending')}</em>}
              </span>
              {owner && m.userId !== userId && m.confirm && (
                <span className="lv-member-act">
                  {!m.roles.includes('owner') && (
                    <button type="button" className="lv-link" disabled={busy !== ''} onClick={() => void run('owner', () => projects.makeOwner(project, m.userId))}>
                      {t('team.makeOwner')}
                    </button>
                  )}
                  <button type="button" className="lv-link lv-danger" disabled={busy !== ''} onClick={() => void run('remove', () => projects.remove(project, m.userId))}>
                    {t('team.remove')}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className="lv-form lv-inline"
        onSubmit={(e) => {
          e.preventDefault();
          setAskAdmins(false);
          void run('invite', () => projects.invite(project, email), t('team.sent', { email }));
        }}
      >
        <label>
          <span>{t('team.invite')}</span>
          <input type="email" required dir="ltr" value={email} disabled={full} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <button type="submit" className="lv-button" disabled={busy !== '' || full || !/\S+@\S+\.\S+/.test(email)} aria-busy={busy === 'invite'}>
          {t('team.send')}
        </button>
      </form>
      <p className="lv-quiet">{full ? t('team.full', { n: MAX_MEMBERS }) : t('team.inviteHint')}</p>
      {askAdmins && (
        <div className="lv-note-box">
          <p>
            <b>{t('team.requestTitle')}</b>
          </p>
          <button type="button" className="lv-button lv-outline" disabled={busy !== ''} onClick={() => void run('request', () => projects.requestInvite({ email, project }), t('team.requested', { email })).then(() => setAskAdmins(false))}>
            {t('team.request')}
          </button>
        </div>
      )}

      <form
        className="lv-form lv-me"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            'me',
            () =>
              projects.updateMe(project, {
                name: mine.name,
                first: mine.first,
                skills: mine.skills
                  .split(/[,،]/)
                  .map((s) => s.trim())
                  .filter(Boolean),
                capacity: Number(mine.capacity),
                ink: mine.ink,
              }),
            t('team.saved'),
          );
        }}
      >
        <h3>{t('team.me')}</h3>
        <div className="lv-row">
          <label>
            <span>{t('team.myName')}</span>
            <input dir="auto" maxLength={80} value={mine.name} onChange={(e) => setMine({ ...mine, name: e.target.value })} />
          </label>
          <label>
            <span>{t('team.myFirst')}</span>
            <input dir="auto" maxLength={40} value={mine.first} onChange={(e) => setMine({ ...mine, first: e.target.value })} />
          </label>
        </div>
        <label>
          <span>{t('team.mySkills')}</span>
          <input dir="auto" value={mine.skills} onChange={(e) => setMine({ ...mine, skills: e.target.value })} />
        </label>
        <div className="lv-row">
          <label>
            <span>{t('team.myCapacity')}</span>
            <input type="number" min={0.5} max={13} step={0.5} value={mine.capacity} onChange={(e) => setMine({ ...mine, capacity: Number(e.target.value) })} />
          </label>
          <fieldset>
            <legend>{t('team.myInk')}</legend>
            <div className="lv-inks">
              {INKS.map((ink) => (
                <label key={ink} className="lv-ink" style={{ '--c': `var(--${ink})` } as React.CSSProperties}>
                  <input type="radio" name="ink" value={ink} checked={mine.ink === ink} onChange={() => setMine({ ...mine, ink })} />
                  <i aria-hidden="true" />
                  <span className="sr-only">{ink}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <button type="submit" className="lv-button" disabled={busy !== ''} aria-busy={busy === 'me'}>
          {t('team.save')}
        </button>
      </form>

      {problem && (
        <p className="lv-problem" role="alert">
          {problem}
        </p>
      )}
      <button
        type="button"
        className="lv-link lv-danger"
        disabled={busy !== ''}
        onClick={() =>
          void run('leave', async () => {
            await projects.leave(project);
            goTo({ name: 'projects' });
          })
        }
      >
        {t('team.leave')}
      </button>
    </Dialog>
  );
}
