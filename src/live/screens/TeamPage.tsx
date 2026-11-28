import { useCallback, useEffect, useState } from 'react';
import { HEX } from '../../brand/palette.ts';
import { useChrome } from '../../app/chrome.ts';
import { useApp, useT } from '../../app/store.ts';
import { Avatar, Badge, Button, Confirm, Menu, Progress, Skeleton } from '../../app/ui.tsx';
import type { Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { MAX_MEMBERS } from '../config.ts';
import { ApiError } from '../errors.ts';
import { projects, type TeamPerson } from '../services.ts';
import { InviteBox } from './InviteBox.tsx';

type Ask = { kind: 'owner' | 'remove'; person: TeamPerson } | null;

/**
 * The team, as a page: everybody with their email, who owns the project, who has not signed in yet, and "you" marked
 * plainly; inviting by email right at the top, with the answer where the person is looking.
 */
export function TeamPage({ project, user }: { project: string; user: User }) {
  const t = useT();
  const { live, people: drawn } = useApp();
  const chrome = useChrome();
  const [people, setPeople] = useState<TeamPerson[] | null>(null);
  const [problem, setProblem] = useState('');
  const [ask, setAsk] = useState<Ask>(null);
  const [acting, setActing] = useState(false);
  const owner = live?.owner ?? false;
  const archived = live?.archived ?? false;

  const load = useCallback(async () => {
    setProblem('');
    try {
      setPeople(await projects.people(project));
    } catch (e) {
      const err = ApiError.from(e);
      setProblem(err.key ? t(err.key as Key) : err.message);
      setPeople((p) => p ?? []);
    }
    // t is read once for the message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  // Read again whenever the team changes through Realtime (someone joined, left, or changed their name).
  useEffect(() => {
    void load();
  }, [load, drawn]);

  const full = (people?.length ?? 0) >= MAX_MEMBERS;

  const act = async () => {
    if (!ask) return;
    setActing(true);
    try {
      if (ask.kind === 'owner') await projects.makeOwner(project, ask.person.member);
      else await projects.remove(project, ask.person.member);
      await load();
      setAsk(null);
    } catch (e) {
      const err = ApiError.from(e);
      setProblem(err.key ? t(err.key as Key) : err.message);
      setAsk(null);
    }
    setActing(false);
  };

  return (
    <div className="page">
      {people === null && <Progress label={t('live.loading')} />}
      <header className="page-head">
        <p className="eyebrow">{t('team.eyebrow')}</p>
        <h1 className="page-title">{t('team.title')}</h1>
        <p className="page-lead">{t('team.lead')}</p>
      </header>

      {!archived && (
        <section className="card section" aria-labelledby="invite-title">
          <h2 id="invite-title">{t('team.invite')}</h2>
          <p className="section-lead">{t('team.inviteHint')}</p>
          <InviteBox project={project} full={full} autoFocus={chrome?.focus === 'invite'} onInvited={() => void load()} />
        </section>
      )}

      <section className="card section" aria-labelledby="people-title">
        <h2 id="people-title">{people ? t('team.count', { n: people.length }) : t('team.people')}</h2>
        {problem && (
          <div className="notice notice-inline" role="alert">
            <p>{problem}</p>
            <Button tone="secondary" small onClick={() => void load()}>
              {t('projects.retry')}
            </Button>
          </div>
        )}
        {people === null ? (
          <ul className="people">
            {[0, 1, 2].map((i) => (
              <li key={i} className="person">
                <Skeleton h={40} w={40} r={20} />
                <span className="person-words">
                  <Skeleton h={16} w="40%" />
                  <Skeleton h={14} w="55%" />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="people">
            {people.map((p) => {
              const drawnAs = drawn.find((d) => d.id === p.member);
              return (
                <li key={p.member} className="person">
                  <Avatar name={p.name} hex={drawnAs?.hex ?? HEX[p.ink] ?? HEX.bone} size={40} />
                  <span className="person-words">
                    <b dir="auto">
                      {p.name}
                      {p.you && <Badge tone="info">{t('team.you')}</Badge>}
                      {p.owner && <Badge>{t('team.owner')}</Badge>}
                      {!p.joined && <Badge tone="warn">{t('team.pending')}</Badge>}
                    </b>
                    <small dir="ltr">{p.email}</small>
                  </span>
                  {owner && !p.you && !archived && (
                    <Menu label={t('team.actionsFor', { name: p.first })} button={<span className="dots" aria-hidden="true" />}>
                      {(close) => (
                        <>
                          {!p.owner && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                close();
                                setAsk({ kind: 'owner', person: p });
                              }}
                            >
                              {t('team.makeOwner')}
                            </button>
                          )}
                          {!p.owner && (
                            <button
                              type="button"
                              role="menuitem"
                              data-danger
                              onClick={() => {
                                close();
                                setAsk({ kind: 'remove', person: p });
                              }}
                            >
                              {t('team.remove')}
                            </button>
                          )}
                          {p.owner && <p className="menu-note">{t('team.ownersStay')}</p>}
                        </>
                      )}
                    </Menu>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="fine">{t('team.who', { name: user.name || user.email })}</p>
      </section>

      {ask && (
        <Confirm
          title={ask.kind === 'owner' ? t('team.ownerTitle', { name: ask.person.first }) : t('team.removeTitle', { name: ask.person.first })}
          body={ask.kind === 'owner' ? t('team.ownerBody') : t('team.removeBody')}
          yes={ask.kind === 'owner' ? t('team.makeOwner') : t('team.remove')}
          no={t('new.cancel')}
          danger={ask.kind === 'remove'}
          busy={acting}
          onYes={() => void act()}
          onNo={() => setAsk(null)}
        />
      )}
    </div>
  );
}
