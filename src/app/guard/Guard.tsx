import { useEffect, useMemo, useRef, useState } from 'react';
import { weekdayName } from '../../engine/calendar.ts';
import { forecast, type Forecast, type Suggestion } from '../../engine/fairguard.ts';
import type { Task } from '../../engine/types.ts';
import { clamp, lerp, smooth } from '../../ink/random.ts';
import { pixelRatio, reducedMotion } from '../../ink/quality.ts';
import { GuardStage, type Pour } from '../../site/sections/guardStage.ts';
import { plop, settle } from '../../site/ui/sound.ts';
import { gsap, rise, useGSAP } from '../motion.ts';
import type { Person } from '../people.ts';
import { Empty } from '../Empty.tsx';
import { planFor, useApp, usePerson, useT, useTeam } from '../store.ts';
import './guard.css';


/** Busiest day of each person when `day` is null, otherwise the load on that day. */
const loadsOf = (ids: string[], f: Forecast, day: number | null) =>
  ids.map((id) => {
    const m = f.members.find((x) => x.member.id === id);
    if (!m) return 0;
    return day === null ? m.peak.ratio : (m.points[day]?.ratio ?? 0);
  });

const word = (person: (id: string) => Person | undefined, s: Suggestion) => {
  const from = person(s.from)?.first ?? '';
  const to = person(s.to)?.first ?? '';
  return s.kind === 'move' ? `Move ${s.taskTitle} from ${from} to ${to}` : `Share ${s.taskTitle} between ${from} and ${to}`;
};

/** Five jars of the week ahead. A move is poured only after a person has said yes. */
export function Guard() {
  const { tasks, approve, undoLast, approved, openTask, say, go } = useApp();
  const tr = useT();
  const team = useTeam();
  const person = usePerson();
  const IDS = useMemo(() => team.members.map((m) => m.id), [team]);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const f = useMemo(() => forecast(team, tasks), [team, tasks]);
  const plan = useMemo(() => planFor(team, tasks), [team, tasks]);
  const [day, setDay] = useState<number | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [loads, setLoads] = useState<number[]>(() => IDS.map(() => 0));
  const clock = useRef(0);
  const live = useRef({ f, day, ids: IDS });
  live.current = { f, day, ids: IDS };
  const pour = useRef<{ from: number; to: number; at: number; before: number[]; after: number[] } | null>(null);

  const previewed: Forecast | null = useMemo(() => {
    if (preview === null || !plan.suggestions[preview]) return null;
    let t: Task[] = tasks;
    for (let i = 0; i <= preview; i += 1) {
      const s = plan.suggestions[i];
      t = t.map((x) => (x.id !== s.taskId ? x : { ...x, assignees: s.kind === 'move' ? [{ member: s.to, share: 1 }] : [{ member: s.from, share: 1 - s.share }, { member: s.to, share: s.share }] }));
    }
    return forecast(team, t);
  }, [preview, plan, tasks, team]);
  const ghost = previewed ? loadsOf(IDS, previewed, day) : null;

  useEffect(() => {
    let stage: GuardStage;
    try {
      stage = new GuardStage(canvas.current!, IDS);
    } catch {
      root.current!.dataset.inkFailed = '';
      return;
    }
    const still = reducedMotion();
    let last = '';
    const tick = (time: number, deltaMs: number) => {
      const dt = Math.min(0.033, deltaMs / 1000);
      clock.current += dt;
      let now = loadsOf(live.current.ids, live.current.f, live.current.day);
      const pours: Pour[] = [];
      const p = pour.current;
      if (p && !still) {
        const q = (clock.current - p.at) / 1.9;
        if (q >= 1) pour.current = null;
        else {
          const k = smooth(clamp((q - 0.12) / 0.76));
          now = now.map((_, i) => lerp(p.before[i], p.after[i], k));
          pours.push({ from: p.from, to: p.to, q });
        }
      }
      const rise_ = still ? 1 : smooth(clamp((clock.current - 0.5) / 1.4));
      now = now.map((v) => v * rise_);
      stage.draw({ loads: now, pours, time: still ? 2 : time, dt, push: 0, ratio: Math.min(1.5, pixelRatio()), still });
      const text = now.map((v) => Math.round(v * 100)).join();
      if (text !== last) {
        last = text;
        setLoads(now.map((v) => Math.round(v * 100)));
      }
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      stage.dispose();
    };
    // The jars are drawn for the people of the project; a new member means new jars.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [IDS.join()]);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      rise(q('.room-title')[0], 0.2);
      gsap.from(q('.gd-right > *'), { opacity: 0, stagger: 0.12, duration: 0.9, delay: 0.5 });
    },
    { scope: root },
  );

  const yes = (s: Suggestion) => {
    const before = loadsOf(IDS, f, day);
    approve(s);
    const after = loadsOf(IDS, forecast(team, useApp.getState().tasks), day);
    pour.current = { from: IDS.indexOf(s.from), to: IDS.indexOf(s.to), at: clock.current, before, after };
    setPreview(null);
    settle();
    gsap.delayedCall(1.1, () => plop(0.6, 0.9));
    say(`${word(person, s)}. Done, and everybody can see it.`, 'good', undoLast);
  };

  const worst = [...f.members].sort((a, b) => b.peak.ratio - a.peak.ratio)[0];

  return (
    <div className="gd" ref={root}>
      <section className="gd-left">
        <h2 className="room-title">Spread it before it spills.</h2>
        {tasks.length === 0 && <Empty title={tr('empty.guardTitle')} line={tr('empty.guardLine')} act={tr('empty.toBoard')} onAct={() => go('board')} />}
        <div className="gd-jars" data-tour="jars">
          <canvas ref={canvas} aria-hidden="true" />
          {ghost && (
            <ul className="gd-ghost" aria-hidden="true">
              {IDS.map((id, i) => (
                <li key={id} style={{ '--level': Math.min(1.12, ghost[i]) } as React.CSSProperties}>
                  <i />
                </li>
              ))}
            </ul>
          )}
        </div>
        <ul className="gd-names">
          {IDS.map((id, i) => (
            <li key={id} data-over={loads[i] > 100}>
              <img src={person(id)!.portrait} alt="" style={{ boxShadow: `0 0 0 3px ${person(id)!.hex}` }} />
              <b>{person(id)!.first}</b>
              <span>
                {loads[i]}%{ghost && Math.round(ghost[i] * 100) !== loads[i] ? <em> to {Math.round(ghost[i] * 100)}%</em> : null}
              </span>
            </li>
          ))}
        </ul>
        <div className="gd-days" role="radiogroup" aria-label="Day" data-tour="days">
          <button type="button" role="radio" aria-checked={day === null} onClick={() => setDay(null)}>
            Hardest day
          </button>
          {f.days.map((d, i) => (
            <button key={d} type="button" role="radio" aria-checked={day === i} onClick={() => setDay(i)} data-storm={f.members.some((m) => m.points[i].ratio > 1)}>
              {weekdayName(d, 'short')} {Number(d.slice(8))}
            </button>
          ))}
        </div>
      </section>
      <section className="gd-right">
        <div className="gd-balance" data-tour="balance">
          <b key={previewed ? `p${previewed.balance}` : f.balance} data-ghost={previewed !== null}>
            {previewed ? previewed.balance : f.balance}
          </b>
          <span>
            team balance,
            <br />
            out of 100
          </span>
        </div>
        {plan.suggestions.length === 0 ? (
          <div className="gd-calm">
            <h3>Nobody goes under.</h3>
            <p>
              {worst.member.first} is the busiest, at {Math.round(worst.peak.ratio * 100)}%. No move would make the team noticeably fairer.
            </p>
          </div>
        ) : (
          plan.suggestions.map((s, i) => (
            <article className="gd-move" key={s.taskId} data-tour={i === 0 ? 'move' : undefined} onPointerEnter={() => setPreview(i)} onPointerLeave={() => setPreview(null)}>
              <div className="gd-faces" aria-hidden="true">
                <img src={person(s.from)!.portrait} alt="" style={{ boxShadow: `0 0 0 3px ${person(s.from)!.hex}` }} />
                <svg width="44" height="20" viewBox="0 0 44 20">
                  <path d="M2 10q10 -10 20 0t20 0M34 4l8 6-8 6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <img src={person(s.to)!.portrait} alt="" style={{ boxShadow: `0 0 0 3px ${person(s.to)!.hex}` }} />
              </div>
              <h3>{word(person, s)}</h3>
              <ul>
                {s.reasons.map((r) => (
                  <li key={r}>{r.replace('→', 'to')}</li>
                ))}
              </ul>
              <div className="gd-act">
                <button type="button" className="gd-yes" disabled={i > 0} onClick={() => yes(s)}>
                  Yes, move it
                </button>
                <button type="button" onClick={() => openTask(s.taskId)}>
                  Look at the task
                </button>
                <span>
                  {s.balanceBefore} to {s.balanceAfter}
                </span>
              </div>
              {i > 0 && <p className="gd-after">Possible after the first one.</p>}
            </article>
          ))
        )}
        {approved.length > 0 && (
          <div className="gd-done">
            {approved.map(({ suggestion: s }) => (
              <p key={s.taskId}>
                <i style={{ background: person(s.to)!.hex }} />
                {word(person, s)}
              </p>
            ))}
            <button type="button" onClick={undoLast}>
              Undo the last move
            </button>
          </div>
        )}
        <p className="gd-note">A load above 100% means that the work due by that day does not fit into the hours before it. Only tasks that have not started can move, and only to somebody with the skills.</p>
      </section>
    </div>
  );
}
