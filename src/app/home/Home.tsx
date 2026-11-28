import { useEffect, useMemo, useRef, useState } from 'react';
import { applySuggestion, type Suggestion } from '../../engine/fairguard.ts';
import type { Task, Team } from '../../engine/types.ts';
import { formatWeekday } from '../../i18n/index.ts';
import { plop, settle } from '../../site/ui/sound.ts';
import { gsap, reducedMotion, rise } from '../motion.ts';
import { personIn, type Person } from '../people.ts';
import { rightsOf } from '../rights.ts';
import { planFor, useApp, usePeople, usePerson, useT, useTeam } from '../store.ts';
import { Button } from '../ui.tsx';
import { FirstSteps } from './FirstSteps.tsx';
import { Mate } from './Mate.tsx';
import { NextRow } from './Next.tsx';
import { usePapers } from './prints.ts';
import { isOpen, nextUp, weekOf } from './week.ts';
import './home.css';

/** Lines under "Next"; a low window shows fewer of them. */
const ROWS = 6;

type T = ReturnType<typeof useT>;

/** The move in plain words, and what it changes for the two people. */
function words(t: T, team: Team, people: Person[], s: Suggestion, tasks: Task[]) {
  const before = weekOf(team, people, tasks);
  const after = weekOf(team, people, applySuggestion(tasks, s));
  const load = (w: typeof before, id: string) => `${Math.round(w.loads.find((l) => l.id === id)!.ratio * 100)}%`;
  const from = personIn(people, s.from)!;
  const to = personIn(people, s.to)!;
  return {
    from,
    to,
    title: t(s.kind === 'move' ? 'home.give' : 'home.share', { task: s.taskTitle, name: to.first }),
    lines: [
      { who: from.first, was: load(before, s.from), will: load(after, s.from) },
      { who: to.first, was: load(before, s.to), will: load(after, s.to) },
    ],
    after,
    key: `${s.kind}-${s.taskId}-${s.to}`,
  };
}

/**
 * The dashboard: one sentence, the people, one decision, and what comes next. Everything else has a room of its own.
 * A decision is offered only to someone who may make it; the others see it, and who can.
 */
export function Home() {
  const { tasks, approve, undoLast, findOwners, openTask, go, say, live, backend, lang } = useApp();
  const t = useT();
  const team = useTeam();
  const people = usePeople();
  const person = usePerson();
  const papers = usePapers(people);
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const [busy, setBusy] = useState<'move' | 'find' | null>(null);
  /** After a yes the next card stays quiet until the pointer comes back to it. */
  const quiet = useRef(false);
  const [later, setLater] = useState<string | null>(null);

  const now = useMemo(() => weekOf(team, people, tasks), [team, people, tasks]);
  const open = tasks.filter((x) => isOpen(x) && x.assignees.length === 0);
  const orphans = open.length;
  // In a real project only some people may give a task nobody has; everybody may take one.
  const givable = live ? open.filter((x) => rightsOf(x, live).steers).length : orphans;
  const move = useMemo(() => planFor(team, tasks).suggestions[0] ?? null, [team, tasks]);
  const told = useMemo(() => (move ? words(t, team, people, move, tasks) : null), [t, team, people, move, tasks]);
  const moveTask = move ? tasks.find((x) => x.id === move.taskId) : undefined;
  const canMove = !live || (moveTask !== undefined && rightsOf(moveTask, live).steers);
  const waiting = told !== null && told.key === later;
  const shown = trying && told && !waiting ? told.after : now;
  const trial = shown !== now;
  const list = useMemo(() => nextUp(tasks, chosen), [tasks, chosen]);

  useEffect(() => {
    if (reducedMotion()) return;
    const enter = gsap.context(() => {
      gsap.from('.hm-card', { y: 22, opacity: 0, duration: 0.8, stagger: 0.08, delay: 0.05, ease: 'expo.out', clearProps: 'transform,opacity' });
      gsap.from('.mate', { y: 14, opacity: 0, duration: 0.7, stagger: 0.05, delay: 0.2, ease: 'expo.out', clearProps: 'transform,opacity' });
    }, root);
    return () => enter.revert();
  }, []);

  const sentence =
    orphans > 0
      ? orphans === 1
        ? t('home.orphan')
        : t('home.orphans', { n: orphans })
      : shown.worst
        ? t('home.tooMuch', { name: shown.worst.member.first, day: formatWeekday(lang, shown.worst.day) })
        : trial
          ? t('home.fineThen')
          : t('home.fine');
  useEffect(() => rise(title.current, 0.05), [sentence]);

  // A new list arrives line by line.
  const before = useRef(chosen);
  useEffect(() => {
    if (before.current === chosen || reducedMotion()) return;
    before.current = chosen;
    const arrive = gsap.from('.next-row', { y: 16, opacity: 0, duration: 0.6, stagger: 0.04, ease: 'expo.out', clearProps: 'transform,opacity' });
    return () => void arrive.revert();
  }, [chosen]);

  const refusal = (e: unknown) => say(backend ? backend.explain(e) : t('error.generic'), 'warn');

  const yes = async () => {
    if (!move || !told || busy) return;
    setTrying(false);
    quiet.current = true;
    setBusy('move');
    try {
      await approve(move);
      settle();
      gsap.delayedCall(0.5, () => plop(0.6, 0.9));
      say(t(move.kind === 'move' ? 'home.moved' : 'home.sharedNow', { task: move.taskTitle, name: told.to.first, a: now.balance, b: told.after.balance }), 'good', undoLast);
    } catch (e) {
      refusal(e);
    } finally {
      setBusy(null);
    }
  };
  const find = async () => {
    if (busy) return;
    setBusy('find');
    try {
      const n = await findOwners();
      // The sample says it itself, with an undo.
      if (live && n > 0) say(n === 1 ? t('home.foundOne') : t('home.foundMany', { n }), 'good');
    } catch (e) {
      refusal(e);
    } finally {
      setBusy(null);
    }
  };
  const choose = (id: string) => {
    plop(0.4, 0.5);
    setChosen(chosen === id ? null : id);
  };
  const room = [...now.loads].sort((a, b) => a.ratio - b.ratio)[0];

  // A real project with no work on it yet starts with its first steps, not with empty rings.
  if (live && tasks.length === 0) return <FirstSteps />;

  return (
    <div className="home" ref={root} data-trial={trial}>
      <header className="hm-top">
        <div className="hm-say" data-tour="home-says">
          <h2 className="room-title" ref={title} key={sentence} aria-live="polite">
            {sentence}
          </h2>
          <p>{t('home.ringNote')}</p>
        </div>
        <button type="button" className="hm-balance hm-card" data-tour="home-balance" data-level={shown.balance >= 75 ? 'good' : shown.balance >= 50 ? 'fair' : 'poor'} onClick={() => go('guard')} aria-label={t('home.balanceLabel', { n: now.balance })}>
          <b>{shown.balance}</b>
          <span>
            {t('home.balance')}
            <br />
            {trial ? t('home.nowAt', { n: now.balance }) : t('home.outOf')}
          </span>
          <i className="hm-bar" aria-hidden="true">
            <i style={{ width: `${shown.balance}%` }} />
          </i>
        </button>
      </header>

      <section className="hm-people hm-card">
        <ul className="hm-team" data-tour="rings">
          {shown.loads.map((l, i) => (
            <Mate key={l.id} id={l.id} ratio={l.ratio} was={trial ? now.loads[i].ratio : null} index={i} paper={papers[l.id] ?? null} chosen={chosen === l.id} onChoose={choose} />
          ))}
        </ul>
        <p className="hm-hint">{chosen ? t('home.showing', { name: person(chosen)!.first }) : t('home.choose')}</p>
      </section>

      <div className="hm-below">
        {orphans > 0 && givable > 0 ? (
          <article className="hm-decide hm-card" data-tour="decide">
            <p className="hm-eyebrow">{t('home.decision')}</p>
            <h3>{givable === 1 ? t('home.findOne') : t('home.findMany', { n: givable })}</h3>
            <p>{t('home.findLine')}</p>
            <div className="hm-act">
              <Button className="hm-yes" busy={busy === 'find'} onClick={() => void find()}>
                {t('home.findYes')}
              </Button>
            </div>
          </article>
        ) : orphans > 0 ? (
          <article className="hm-decide hm-card" data-tour="decide">
            <p className="hm-eyebrow">{t('home.decision')}</p>
            <h3>{t('home.takeTitle')}</h3>
            <p>{t('home.takeLine')}</p>
            <div className="hm-act">
              <button type="button" className="hm-yes" onClick={() => go('board')}>
                {t('home.takeGo')}
              </button>
            </div>
          </article>
        ) : told && !waiting ? (
          <article
            className="hm-decide hm-card"
            data-tour="decide"
            key={told.key}
            onPointerEnter={(e) => e.pointerType !== 'touch' && !quiet.current && setTrying(true)}
            onPointerLeave={() => {
              quiet.current = false;
              setTrying(false);
            }}
          >
            <div className="hm-eyebrow">
              {t('home.decision')}
              <span className="hm-faces" aria-hidden="true">
                <img src={told.from.portrait} alt="" width={190} height={252} style={{ '--c': told.from.hex } as React.CSSProperties} />
                <svg viewBox="0 0 44 20">
                  <path d="M2 10q10 -10 20 0t20 0M34 4l8 6-8 6" />
                </svg>
                <img src={told.to.portrait} alt="" width={190} height={252} style={{ '--c': told.to.hex } as React.CSSProperties} />
              </span>
            </div>
            <h3>{told.title}</h3>
            <ul className="hm-change">
              {told.lines.map((l) => (
                <li key={l.who}>
                  {l.who} <s>{l.was}</s> <b>{l.will}</b>
                </li>
              ))}
            </ul>
            {!canMove && <p>{t('home.onlySteer', { name: told.from.first })}</p>}
            <div className="hm-act">
              {canMove && (
                <Button className="hm-yes" data-tour="yes" busy={busy === 'move'} onClick={() => void yes()}>
                  {move!.kind === 'move' ? t('home.yesMove') : t('home.yesShare')}
                </Button>
              )}
              <button
                type="button"
                className="hm-no"
                disabled={busy === 'move'}
                onClick={() => {
                  setTrying(false);
                  setLater(told.key);
                }}
              >
                {t('home.notNow')}
              </button>
              <button type="button" className="hm-why" onClick={() => go('guard')}>
                {t('home.why')}
              </button>
            </div>
          </article>
        ) : (
          <article className="hm-decide hm-card" data-calm="true" data-tour="decide">
            <p className="hm-eyebrow">{waiting ? t('home.later') : t('home.calm')}</p>
            <h3>{waiting ? told.title : t('home.calmTitle')}</h3>
            <p>{waiting ? t('home.waits') : t('home.roomMost', { name: person(room.id)!.first, n: Math.round(room.ratio * 100) })}</p>
            <div className="hm-act">
              {waiting ? (
                <button type="button" className="hm-yes" onClick={() => setLater(null)}>
                  {t('home.lookAgain')}
                </button>
              ) : (
                <button type="button" className="hm-yes" onClick={() => go('guard')}>
                  {t('home.seeWorkload')}
                </button>
              )}
            </div>
          </article>
        )}

        <section className="hm-next hm-card" data-tour="next">
          <header>
            <h3>{chosen ? t('home.whose', { name: person(chosen)!.first }) : t('home.next')}</h3>
            {chosen ? (
              <button type="button" onClick={() => setChosen(null)}>
                {t('home.everybody')}
              </button>
            ) : (
              <button type="button" onClick={() => go('board')}>
                {t('home.seeBoard')}
              </button>
            )}
          </header>
          <ul key={chosen ?? 'all'}>
            {list.slice(0, ROWS).map((x) => (
              <NextRow key={x.id} task={x} onOpen={openTask} />
            ))}
          </ul>
          {list.length === 0 && (
            <p>
              {t('home.nothingOpen')} {chosen && person(chosen) ? t('home.roomForMore', { name: person(chosen)!.first }) : ''}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
