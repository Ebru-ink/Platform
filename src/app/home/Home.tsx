import { useEffect, useMemo, useRef, useState } from 'react';
import { HEX, tints } from '../../brand/palette.ts';
import { applySuggestion, type Suggestion } from '../../engine/fairguard.ts';
import type { Task } from '../../engine/types.ts';
import { inkState, type Drop } from '../../ink/Marble.ts';
import { rng } from '../../ink/random.ts';
import { inkTexture } from '../../ink/texture.ts';
import { plop, settle } from '../../site/ui/sound.ts';
import { gsap, reducedMotion, rise } from '../motion.ts';
import { person } from '../people.ts';
import { planFor, useApp } from '../store.ts';
import { Edge } from './Edge.tsx';
import { Mate } from './Mate.tsx';
import { NextRow } from './Next.tsx';
import { usePapers } from './prints.ts';
import { isOpen, nextUp, weekOf } from './week.ts';
import './home.css';

/** Lines under "Next"; a low window shows fewer of them. */
const ROWS = 6;

/** Calm water in the tints of one blue. */
const water = () =>
  inkTexture('home-water', 1600, 700, () => {
    const r = rng(64);
    const drops: Drop[] = [];
    for (let i = 0; i < 13; i += 1) {
      const x = (r() - 0.5) * 2.5;
      const y = (r() - 0.5) * 1.2;
      let q = 0.14 + r() * 0.22;
      for (const c of [1, 0, 2, 0]) {
        drops.push({ x, y, r: q, c });
        q *= 0.76;
      }
    }
    const t = tints(HEX.blue);
    const soft = (a: number) => t[0].map((v, k) => v + (t[a][k] - v) * 0.3) as unknown as (typeof t)[number];
    return inkState({
      palette: [t[0], soft(1), soft(2), t[0], t[0], t[0], t[0], soft(1)],
      drops,
      warp: [0.55, 0.8, 1.4, 0.3],
      vortices: [
        { x: -0.8, y: 0.1, r: 0.45, a: 2.2 },
        { x: 0.6, y: -0.1, r: 0.5, a: -2.4 },
      ],
      vein: [0.004, 0.3, 0.8],
      veinOpacity: 0.12,
      pool: 0.04,
      grain: 0.014,
    });
  });

/** The move in plain words, and what it changes for the two people. */
function words(s: Suggestion, tasks: Task[]) {
  const before = weekOf(tasks);
  const after = weekOf(applySuggestion(tasks, s));
  const load = (w: typeof before, id: string) => `${Math.round(w.loads.find((l) => l.id === id)!.ratio * 100)}%`;
  const from = person(s.from)!;
  const to = person(s.to)!;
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
  const { tasks, approve, undoLast, findOwners, openTask, go, say } = useApp();
  const papers = usePapers();
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  /** After a yes the next card stays quiet until the pointer comes back to it. */
  const quiet = useRef(false);
  const [later, setLater] = useState<string | null>(null);

  const now = useMemo(() => weekOf(tasks), [tasks]);
  const orphans = tasks.filter((t) => isOpen(t) && t.assignees.length === 0).length;
  const move = useMemo(() => planFor(tasks).suggestions[0] ?? null, [tasks]);
  const told = useMemo(() => (move ? words(move, tasks) : null), [move, tasks]);
  const waiting = told !== null && told.key === later;
  const shown = trying && told && !waiting ? told.after : now;
  const trial = shown !== now;
  const list = useMemo(() => nextUp(tasks, chosen), [tasks, chosen]);

  // The water reaches up behind the header of the page.
  useEffect(() => {
    const stage = root.current!.closest<HTMLElement>('.stage');
    let stale = false;
    water()
      .then((url) => !stale && stage?.style.setProperty('--bath', `url(${url})`))
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, []);

  useEffect(() => {
    if (reducedMotion()) return;
    const enter = gsap.context(() => {
      gsap.from('.mate', { y: 60, opacity: 0, duration: 1.1, stagger: 0.07, delay: 0.1, ease: 'expo.out', clearProps: 'transform,opacity' });
      gsap.from('.hm-paper', { yPercent: 24, duration: 1.1, ease: 'expo.out', clearProps: 'transform' });
      gsap.from('.hm-decide, .hm-next', { y: 46, opacity: 0, duration: 1, stagger: 0.1, delay: 0.25, clearProps: 'transform,opacity' });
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

  return (
    <div className="home" ref={root} data-trial={trial}>
      <section className="hm-week">
        <header className="hm-top">
          <div className="hm-say" data-tour="home-says">
            <h2 className="room-title" ref={title} key={sentence} aria-live="polite">
              {sentence}
            </h2>
            <p>A full ring is all that one person can carry.</p>
          </div>
          <button type="button" className="hm-balance" data-tour="home-balance" onClick={() => go('guard')} aria-label={`Team balance ${now.balance} out of 100. Open the week ahead.`}>
            <b>{shown.balance}</b>
            <span>
              team balance,
              <br />
              {trial ? `now ${now.balance}` : 'out of 100'}
            </span>
          </button>
        </header>
        <ul className="hm-team" data-tour="rings">
          {shown.loads.map((l, i) => (
            <Mate key={l.id} id={l.id} ratio={l.ratio} was={trial ? now.loads[i].ratio : null} index={i} paper={papers[l.id] ?? null} chosen={chosen === l.id} onChoose={choose} />
          ))}
        </ul>
      </section>

      <section className="hm-paper">
        <Edge className="hm-edge" />
        {orphans > 0 ? (
          <article className="hm-decide" data-tour="decide">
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
            className="hm-decide"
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
          <article className="hm-decide" data-calm="true" data-tour="decide">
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

        <section className="hm-next" data-tour="next">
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
      </section>
    </div>
  );
}
