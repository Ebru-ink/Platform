import { useEffect, useMemo, useRef, useState } from 'react';
import { applySuggestion, type Suggestion } from '../../engine/fairguard.ts';
import type { Task, Team } from '../../engine/types.ts';
import { plop, settle } from '../../site/ui/sound.ts';
import { gsap, reducedMotion, rise } from '../motion.ts';
import { personIn, type Person } from '../people.ts';
import { planFor, useApp, usePeople, usePerson, useTeam } from '../store.ts';
import { FirstSteps } from './FirstSteps.tsx';
import { Mate } from './Mate.tsx';
import { NextRow } from './Next.tsx';
import { usePapers } from './prints.ts';
import { isOpen, nextUp, weekOf } from './week.ts';
import './home.css';

/** Lines under "Next"; a low window shows fewer of them. */
const ROWS = 6;

/** The move in plain words, and what it changes for the two people. */
function words(team: Team, people: Person[], s: Suggestion, tasks: Task[]) {
  const before = weekOf(team, people, tasks);
  const after = weekOf(team, people, applySuggestion(tasks, s));
  const load = (w: typeof before, id: string) => `${Math.round(w.loads.find((l) => l.id === id)!.ratio * 100)}%`;
  const from = personIn(people, s.from)!;
  const to = personIn(people, s.to)!;
  return {
    from,
    to,
    title: s.kind === 'move' ? `Give ${s.taskTitle} to ${to.first}.` : `Share ${s.taskTitle} with ${to.first}.`,
    lines: [
      { who: from.first, was: load(before, s.from), will: load(after, s.from) },
      { who: to.first, was: load(before, s.to), will: load(after, s.to) },
    ],
    after,
    key: `${s.kind}-${s.taskId}-${s.to}`,
  };
}

/**
 * The dashboard: one sentence, five people, one decision, and what comes next. Everything else has
 * a room of its own.
 */
export function Home() {
  const { tasks, approve, undoLast, findOwners, openTask, go, say, live } = useApp();
  const team = useTeam();
  const people = usePeople();
  const person = usePerson();
  const papers = usePapers(people);
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  /** After a yes the next card stays quiet until the pointer comes back to it. */
  const quiet = useRef(false);
  const [later, setLater] = useState<string | null>(null);

  const now = useMemo(() => weekOf(team, people, tasks), [team, people, tasks]);
  const orphans = tasks.filter((t) => isOpen(t) && t.assignees.length === 0).length;
  const move = useMemo(() => planFor(team, tasks).suggestions[0] ?? null, [team, tasks]);
  const told = useMemo(() => (move ? words(team, people, move, tasks) : null), [team, people, move, tasks]);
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
      ? `${orphans} ${orphans === 1 ? 'task has' : 'tasks have'} no owner.`
      : shown.worst
        ? `${shown.worst.member.first} goes under on ${shown.worst.weekday}.`
        : trial
          ? 'Then nobody goes under.'
          : 'Nobody goes under.';
  useEffect(() => rise(title.current, 0.05), [sentence]);

  // A new list arrives line by line.
  const before = useRef(chosen);
  useEffect(() => {
    if (before.current === chosen || reducedMotion()) return;
    before.current = chosen;
    const arrive = gsap.from('.next-row', { y: 16, opacity: 0, duration: 0.6, stagger: 0.04, ease: 'expo.out', clearProps: 'transform,opacity' });
    return () => void arrive.revert();
  }, [chosen]);

  const yes = () => {
    if (!move || !told) return;
    setTrying(false);
    quiet.current = true;
    approve(move);
    settle();
    gsap.delayedCall(0.5, () => plop(0.6, 0.9));
    say(`${move.taskTitle} is ${move.kind === 'move' ? 'with' : 'shared with'} ${told.to.first} now. Balance ${now.balance} to ${told.after.balance}.`, 'good', undoLast);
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
          <p>A full ring is all that one person can carry.</p>
        </div>
        <button type="button" className="hm-balance hm-card" data-tour="home-balance" data-level={shown.balance >= 75 ? 'good' : shown.balance >= 50 ? 'fair' : 'poor'} onClick={() => go('guard')} aria-label={`Team balance ${now.balance} out of 100. Open the week ahead.`}>
          <b>{shown.balance}</b>
          <span>
            team balance,
            <br />
            {trial ? `now ${now.balance}` : 'out of 100'}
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
        <p className="hm-hint">{chosen ? `Showing ${person(chosen)!.first}’s work. Choose again to see everybody.` : 'Choose a person to see only their work.'}</p>
      </section>

      <div className="hm-below">
        {orphans > 0 ? (
          <article className="hm-decide hm-card" data-tour="decide">
            <p className="hm-eyebrow">One decision</p>
            <h3>
              Find somebody for {orphans} {orphans === 1 ? 'task' : 'tasks'}.
            </h3>
            <p>ebru looks for people with the skills and the room.</p>
            <div className="hm-act">
              <button type="button" className="hm-yes" onClick={findOwners}>
                Yes, find them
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
              One decision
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
            <div className="hm-act">
              <button type="button" className="hm-yes" data-tour="yes" onClick={yes}>
                Yes, {move!.kind === 'move' ? 'move' : 'share'} it
              </button>
              <button
                type="button"
                className="hm-no"
                onClick={() => {
                  setTrying(false);
                  setLater(told.key);
                }}
              >
                Not now
              </button>
              <button type="button" className="hm-why" onClick={() => go('guard')}>
                Why?
              </button>
            </div>
          </article>
        ) : (
          <article className="hm-decide hm-card" data-calm="true" data-tour="decide">
            <p className="hm-eyebrow">{waiting ? 'For later' : 'Nothing to decide'}</p>
            <h3>{waiting ? told.title : 'The week is shared.'}</h3>
            <p>{waiting ? 'It waits here. Nothing moves without a yes.' : `${person(room.id)!.first} has the most room, with ${Math.round(room.ratio * 100)}%.`}</p>
            <div className="hm-act">
              {waiting ? (
                <button type="button" className="hm-yes" onClick={() => setLater(null)}>
                  Look again
                </button>
              ) : (
                <button type="button" className="hm-yes" onClick={() => go('guard')}>
                  See the week ahead
                </button>
              )}
            </div>
          </article>
        )}

        <section className="hm-next hm-card" data-tour="next">
          <header>
            <h3>{chosen ? `${person(chosen)!.first}’s work` : 'Next'}</h3>
            {chosen ? (
              <button type="button" onClick={() => setChosen(null)}>
                Show everybody
              </button>
            ) : (
              <button type="button" onClick={() => go('board')}>
                See the board
              </button>
            )}
          </header>
          <ul key={chosen ?? 'all'}>
            {list.slice(0, ROWS).map((t) => (
              <NextRow key={t.id} task={t} onOpen={openTask} />
            ))}
          </ul>
          {list.length === 0 && <p>Nothing is open. {person(chosen!)?.first} has room for more.</p>}
        </section>
      </div>
    </div>
  );
}
