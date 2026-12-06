import { useMemo, useRef, useState } from 'react';
import { applySuggestion, forecast, OVERLOAD, skillsToLearn, whyUnmovable, type Forecast, type Suggestion } from '../../engine/fairguard.ts';
import { round1 } from '../../engine/fairproof.ts';
import type { Task, Team } from '../../engine/types.ts';
import { HEX } from '../../brand/palette.ts';
import { formatList, type Lang } from '../../i18n/index.ts';
import { plop, settle } from '../../site/ui/sound.ts';
import { gsap, rise, useGSAP } from '../motion.ts';
import type { Person } from '../people.ts';
import { rightsOf } from '../rights.ts';
import { planFor, useApp, usePerson, useT, useTeam } from '../store.ts';
import { KalemAsk } from '../kalem/KalemAsk.tsx';
import { Avatar, Button, EmptyState } from '../ui.tsx';
import './guard.css';

type T = ReturnType<typeof useT>;

const pct = (ratio: number) => Math.round(ratio * 100);

/** Each person's load: their share of the whole project against an even share. */
const loadsOf = (ids: string[], f: Forecast) => ids.map((id) => f.members.find((x) => x.member.id === id)?.load ?? 0);
const word = (t: T, person: (id: string) => Person | undefined, s: Suggestion) => {
  const from = person(s.from)?.first ?? '';
  const to = person(s.to)?.first ?? '';
  return t(s.kind === 'move' ? 'guard.move' : 'guard.share', { task: s.taskTitle, from, to });
};

/**
 * Why each move, in the open language: who can take it (or who shares it to learn what it needs), and what it does to
 * both people, one move after the other.
 */
function reasonsOf(t: T, lang: Lang, team: Team, tasks: Task[], suggestions: Suggestion[], person: (id: string) => Person | undefined): string[][] {
  const loadOf = (f: Forecast, id: string) => pct(f.members.find((m) => m.member.id === id)?.load ?? 0);
  let current = tasks;
  return suggestions.map((s) => {
    const before = forecast(team, current);
    const task = current.find((x) => x.id === s.taskId);
    const mate = team.members.find((m) => m.id === s.to);
    const learn = s.kind === 'split' && task && mate ? skillsToLearn(mate, task) : [];
    current = applySuggestion(current, s);
    const after = forecast(team, current);
    const from = person(s.from)?.first ?? '';
    const to = person(s.to)?.first ?? '';
    return [
      s.kind === 'move'
        ? t('guard.skills', { name: to, task: s.taskTitle })
        : learn.length
          ? t('guard.learn', { name: to, skills: formatList(lang, learn), owner: from, task: s.taskTitle })
          : t('guard.pair', { name: to, task: s.taskTitle }),
      t('guard.load', { name: from, a: loadOf(before, s.from), b: loadOf(after, s.from) }),
      t('guard.load', { name: to, a: loadOf(before, s.to), b: loadOf(after, s.to) }),
    ];
  });
}

/**
 * The workload: each person's share of the whole project's work against an even share, as a bar per person with the
 * even line marked, who holds what in a table under it, and the smallest fair moves beside it. A move is made only after a person said yes, and the server made it. Plain HTML, so the
 * numbers show on every machine, the same numbers Kalem reads.
 */
export function Guard() {
  const { tasks, approve, undoLast, approved, openTask, say, go, live: project, backend, lang } = useApp();
  const tr = useT();
  const [busy, setBusy] = useState(false);
  const team = useTeam();
  const person = usePerson();
  const ids = useMemo(() => team.members.map((m) => m.id), [team]);
  const root = useRef<HTMLDivElement>(null);
  const f = useMemo(() => forecast(team, tasks), [team, tasks]);
  const plan = useMemo(() => planFor(team, tasks), [team, tasks]);
  const [preview, setPreview] = useState<number | null>(null);

  const previewed: Forecast | null = useMemo(() => {
    if (preview === null || !plan.suggestions[preview]) return null;
    let t: Task[] = tasks;
    for (let i = 0; i <= preview; i += 1) t = applySuggestion(t, plan.suggestions[i]);
    return forecast(team, t);
  }, [preview, plan, tasks, team]);
  const loads = loadsOf(ids, f);
  const ghost = previewed ? loadsOf(ids, previewed) : null;
  const scale = Math.max(1, ...loads, ...(ghost ?? []));

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      rise(q('.page-title')[0], 0.2);
      const from = document.documentElement.dir === 'rtl' ? '100% 50%' : '0% 50%';
      gsap.from(q('.gd-fill'), { scaleX: 0, transformOrigin: from, stagger: 0.05, duration: 0.9, delay: 0.15, ease: 'expo.out', clearProps: 'transform' });
    },
    { scope: root, dependencies: [tasks.length > 0] },
  );

  const yes = async (s: Suggestion) => {
    if (busy) return;
    setBusy(true);
    try {
      await approve(s);
    } catch (e) {
      say(backend ? backend.explain(e) : tr('error.generic'), 'warn');
      return;
    } finally {
      setBusy(false);
    }
    setPreview(null);
    settle();
    gsap.delayedCall(0.4, () => plop(0.6, 0.9));
    say(tr('guard.done', { what: word(tr, person, s) }), 'good', undoLast);
  };

  const reasons = useMemo(() => reasonsOf(tr, lang, team, tasks, plan.suggestions, person), [tr, lang, team, tasks, plan, person]);
  const steers = (s: Suggestion) => {
    const task = tasks.find((x) => x.id === s.taskId);
    return !project || (task !== undefined && rightsOf(task, project).steers);
  };
  const worst = [...f.members].sort((a, b) => b.load - a.load)[0];
  const over = f.members.filter((m) => m.load > OVERLOAD).length;
  const balance = previewed ? previewed.balance : f.balance;
  const solo = team.members.length < 2;
  const unevenBlocked = !solo && f.total > 0 && plan.suggestions.length === 0 && (over > 0 || f.balance < 80) && worst;
  const unmovable = useMemo(
    () => (unevenBlocked && worst ? whyUnmovable(team, tasks, worst.member.id).map((r) => tr(`home.unmovable.${r}`)) : []),
    [unevenBlocked, worst, team, tasks, tr],
  );

  return (
    <div className="gd scroll" ref={root}>
      <div className="page">
        <header className="page-head page-head-row">
          <div>
            <p className="eyebrow">{tr('room.guard')}</p>
            <h1 className="page-title">{tr('guard.title')}</h1>
            <p className="page-lead">{tr('guard.lead')}</p>
          </div>
          {tasks.length > 0 && <KalemAsk question={tr('kalem.askLoad')} />}
        </header>
        {tasks.length === 0 ? (
          <EmptyState title={tr('empty.guardTitle')} line={tr('empty.guardLine')} color={HEX.saff}>
            <Button onClick={() => go('board')}>{tr('empty.toBoard')}</Button>
          </EmptyState>
        ) : (
          <>
            <dl className="stats" data-tour="balance">
              <div>
                <dt>{tr('guard.statBalance')}</dt>
                <dd data-tone={balance >= 80 ? 'good' : balance >= 60 ? undefined : 'warn'}>
                  {balance}
                  <small>{tr('home.outOf')}</small>
                </dd>
              </div>
              {worst && (
                <div>
                  <dt>{tr('guard.statBusiest', { name: worst.member.first })}</dt>
                  <dd data-tone={worst.load > OVERLOAD ? 'bad' : undefined}>
                    {pct(worst.load)}%<small>{tr('guard.ofEven')}</small>
                  </dd>
                </div>
              )}
              <div>
                <dt>{tr('guard.statOver')}</dt>
                <dd data-tone={over ? 'bad' : 'good'}>{over}</dd>
              </div>
              <div>
                <dt>{tr('guard.statRisk')}</dt>
                <dd data-tone={f.tasksAtRisk ? 'warn' : undefined}>{f.tasksAtRisk}</dd>
              </div>
            </dl>
            <div className="gd-grid">
              <div className="gd-main">
                <section className="card gd-load" aria-labelledby="gd-load-title" data-tour="jars">
                  <header className="gd-load-head">
                    <h2 id="gd-load-title">{tr('guard.shareTitle')}</h2>
                  </header>
                  <ul className="gd-rows" style={{ '--even': `${(1 / scale) * 100}%` } as React.CSSProperties}>
                    {ids.map((id, i) => {
                      const p = person(id)!;
                      const now = loads[i];
                      const then = ghost?.[i];
                      const moved = then !== undefined && pct(then) !== pct(now);
                      return (
                        <li key={id} className="gd-row" data-over={now > OVERLOAD || undefined}>
                          <span className="gd-who">
                            <Avatar person={p} size={30} />
                            <b>{p.first}</b>
                          </span>
                          <span className="gd-track" aria-hidden="true">
                            <i
                              className="gd-fill"
                              data-above={now > 1 || undefined}
                              style={{
                                width: `${(now / scale) * 100}%`,
                                '--c': p.hex,
                                '--above-from': now > 1 ? `${100 / now}%` : undefined,
                              } as React.CSSProperties}
                            />
                            {moved && <i className="gd-ghost" style={{ width: `${(then / scale) * 100}%` }} />}
                          </span>
                          <span className="gd-num">
                            {now > OVERLOAD && (
                              <svg viewBox="0 0 16 16" aria-hidden="true">
                                <path d="M8 2.5 14.5 13.5h-13L8 2.5ZM8 6.5v3M8 11.5v.01" />
                              </svg>
                            )}
                            {pct(now)}%{moved && <em>→ {pct(then)}%</em>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="gd-key">
                    <span>
                      <i className="gd-key-line" aria-hidden="true" />
                      {tr('guard.keyEven')}
                    </span>
                    <span>
                      <i className="gd-key-over" aria-hidden="true" />
                      {tr('guard.keyOver')}
                    </span>
                    {ghost && (
                      <span>
                        <i className="gd-key-ghost" aria-hidden="true" />
                        {tr('guard.keyAfter')}
                      </span>
                    )}
                  </p>
                </section>
                <section className="card gd-week" aria-labelledby="gd-week-title">
                  <h2 id="gd-week-title">{tr('guard.held')}</h2>
                  <div className="gd-table-wrap">
                    <table className="gd-table gd-held">
                      <thead>
                        <tr>
                          <th scope="col">
                            <span className="sr-only">{tr('guard.person')}</span>
                          </th>
                          <th scope="col">{tr('guard.colTasks')}</th>
                          <th scope="col">{tr('guard.colHeld')}</th>
                          <th scope="col">{tr('guard.colLeft')}</th>
                          <th scope="col">{tr('guard.colShare')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {f.members.map((m) => (
                          <tr key={m.member.id}>
                            <th scope="row">{m.member.first}</th>
                            <td>{tasks.filter((x) => x.status !== 'backlog' && x.assignees.some((a) => a.member === m.member.id)).length}</td>
                            <td>{round1(m.work)}</td>
                            <td>{round1(m.remaining)}</td>
                            <td data-over={m.load > OVERLOAD || undefined}>{pct(m.share)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
              <aside className="gd-side" aria-label={tr('guard.moves')}>
                {plan.suggestions.length === 0 ? (
                  solo ? (
                    <div className="card gd-calm">
                      <span className="gd-calm-mark" aria-hidden="true" />
                      <h3>{tr('guard.soloTitle')}</h3>
                      <p>{tr('guard.soloLine')}</p>
                    </div>
                  ) : f.total === 0 ? (
                    <div className="card gd-calm">
                      <span className="gd-calm-mark" aria-hidden="true" />
                      <h3>{tr('guard.zeroTitle')}</h3>
                      <p>{tr('guard.zeroLine')}</p>
                    </div>
                  ) : unevenBlocked ? (
                    <div className="card gd-calm" data-tone="warn">
                      <span className="gd-calm-mark" aria-hidden="true" />
                      <h3>{tr('guard.unevenTitle', { name: worst.member.first, n: pct(worst.load) })}</h3>
                      <p>{unmovable.length ? tr('home.unevenWhy', { reasons: formatList(lang, unmovable) }) : tr('home.unevenLine')}</p>
                      <KalemAsk question={tr('home.unevenAsk', { name: worst.member.first })} />
                    </div>
                  ) : (
                    <div className="card gd-calm">
                      <span className="gd-calm-mark" aria-hidden="true" />
                      <h3>{tr('home.fine')}</h3>
                      {worst && <p>{tr('guard.calmLine', { name: worst.member.first, n: pct(worst.load) })}</p>}
                    </div>
                  )
                ) : (
                  plan.suggestions.map((s, i) => (
                    <article
                      className="card gd-move"
                      key={s.taskId}
                      data-tour={i === 0 ? 'move' : undefined}
                      data-previewing={preview === i || undefined}
                      onPointerEnter={() => setPreview(i)}
                      onPointerLeave={() => setPreview(null)}
                      onFocus={() => setPreview(i)}
                      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setPreview(null)}
                    >
                      <div className="gd-faces" aria-hidden="true">
                        <Avatar person={person(s.from)} size={34} />
                        <svg width="34" height="16" viewBox="0 0 34 16">
                          <path d="M2 8h28M24 3l6 5-6 5" />
                        </svg>
                        <Avatar person={person(s.to)} size={34} />
                        <span className="gd-delta">{tr('guard.balance', { a: s.balanceBefore, b: s.balanceAfter })}</span>
                      </div>
                      <h3>{word(tr, person, s)}</h3>
                      <ul>
                        {reasons[i]?.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                      {!steers(s) && <p className="gd-after">{tr('home.onlySteer', { name: person(s.from)?.first ?? '' })}</p>}
                      {i > 0 && <p className="gd-after">{tr('guard.after')}</p>}
                      <div className="gd-act">
                        {steers(s) && (
                          <Button disabled={i > 0} busy={busy && i === 0} onClick={() => void yes(s)}>
                            {s.kind === 'move' ? tr('home.yesMove') : tr('home.yesShare')}
                          </Button>
                        )}
                        <Button tone="ghost" onClick={() => openTask(s.taskId)}>
                          {tr('guard.look')}
                        </Button>
                      </div>
                    </article>
                  ))
                )}
                {approved.length > 0 && (
                  <div className="card gd-done">
                    {approved.map(({ suggestion: s }) => (
                      <p key={s.taskId}>
                        <i style={{ background: person(s.to)!.hex }} />
                        {word(tr, person, s)}
                      </p>
                    ))}
                    <button type="button" className="text-btn" onClick={undoLast}>
                      {tr('guard.undo')}
                    </button>
                  </div>
                )}
                <p className="gd-note">{tr('guard.note')}</p>
              </aside>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
