import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { HAND_C } from '../../brand/hands.ts';
import { HEX } from '../../brand/palette.ts';
import { contributionReport, round1, type ContributionLine } from '../../engine/fairproof.ts';
import { pixelRatio, reducedMotion } from '../../ink/quality.ts';
import { shortTitle } from '../../site/data.ts';
import { barInk, ProofInk, type BarTarget, type LensTarget } from '../../site/sections/proofInk.ts';
import { Hand } from '../../site/ui/Hand.tsx';
import { gsap, rise, useGSAP } from '../motion.ts';
import { Empty } from '../Empty.tsx';
import { useApp, usePerson, useT, useTeam } from '../store.ts';
import './proof.css';

interface Reading {
  bar: number;
  line: ContributionLine;
  x: number;
}

/** Where one proven piece ends and the next begins. */
function marks(lines: ContributionLine[]): number[] {
  const out: number[] = [];
  let sum = 0;
  for (const l of lines) {
    if (l.verified <= 0) continue;
    sum += l.verified;
    out.push(sum);
  }
  return out.slice(0, -1);
}

function lineAt(lines: ContributionLine[], at: number): ContributionLine | null {
  let sum = 0;
  for (const l of lines) {
    if (l.verified <= 0) continue;
    sum += l.verified;
    if (at <= sum) return l;
  }
  const claimed = lines.reduce((s, l) => s + l.claimed, 0);
  if (at > claimed) return null;
  return lines.find((l) => l.pending) ?? null;
}

/** Five bars of real ink. Every piece can be read, opened and challenged. */
export function Proof() {
  const { tasks, openTask, setMember, go } = useApp();
  const team = useTeam();
  const tr = useT();
  const person = usePerson();
  const report = useMemo(() => contributionReport(team, tasks), [team, tasks]);
  const rows = useMemo(() => [...report.members].sort((a, b) => b.claimed - a.claimed), [report]);
  const longest = Math.max(...rows.map((m) => m.claimed), 1);
  const root = useRef<HTMLDivElement>(null);
  const bars = useRef<(HTMLCanvasElement | null)[]>([]);
  const lensEl = useRef<HTMLDivElement>(null);
  const lensCanvas = useRef<HTMLCanvasElement>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const live = useRef({ rows, longest, reading });
  live.current = { rows, longest, reading };
  const move = useRef<{ x: (v: number) => void; y: (v: number) => void } | null>(null);

  useEffect(() => {
    const still = reducedMotion();
    let ink: ProofInk;
    try {
      ink = new ProofInk();
    } catch {
      root.current!.dataset.inkFailed = '';
      return;
    }
    const states = new Map<string, BarTarget['state']>();
    const fills: Record<string, number> = {};
    const speeds: Record<string, number> = {};
    const motion: Record<string, number> = {};
    let clock = 0;
    const tick = (time: number, deltaMs: number) => {
      const dt = Math.min(0.04, deltaMs / 1000);
      clock += dt;
      const now = live.current;
      const targets: BarTarget[] = now.rows.map((m, i) => {
        const id = m.member.id;
        if (!states.has(id)) states.set(id, barInk(id, i));
        const goal = clock > 0.25 + i * 0.1 ? m.vcs / now.longest : 0;
        fills[id] ??= 0;
        speeds[id] ??= 0;
        motion[id] ??= 0;
        if (still) fills[id] = goal;
        else {
          speeds[id] += (34 * (goal - fills[id]) - 9.4 * speeds[id]) * dt;
          fills[id] = Math.max(0, fills[id] + speeds[id] * dt);
          motion[id] += (Math.min(1, Math.abs(speeds[id]) * 1.5) - motion[id]) * Math.min(1, dt * 9);
        }
        return { member: id, canvas: bars.current[i]!, fill: fills[id], state: states.get(id)! };
      });
      if (targets.some((t) => !t.canvas)) return;
      const r = now.reading;
      let lens: LensTarget | null = null;
      if (r && lensCanvas.current) {
        const c = targets[r.bar].canvas;
        lens = { canvas: lensCanvas.current, bar: r.bar, x: (r.x * c.clientWidth - c.clientWidth / 2) / c.clientHeight, y: 0 };
      }
      ink.draw(targets, lens, Math.min(pixelRatio(), 1.5), still ? 1 : time, targets.map((t) => motion[t.member]));
    };
    gsap.ticker.add(tick);
    move.current = { x: gsap.quickTo(lensEl.current, 'x', { duration: 0.45, ease: 'power3.out' }), y: gsap.quickTo(lensEl.current, 'y', { duration: 0.45, ease: 'power3.out' }) };
    return () => {
      gsap.ticker.remove(tick);
      ink.dispose();
    };
  }, []);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      rise(q('.room-title')[0], 0.2);
      gsap.from(q('.pf-row'), { opacity: 0, y: 30, stagger: 0.07, duration: 0.9, delay: 0.3 });
    },
    { scope: root },
  );

  const read = (index: number) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    const box = e.currentTarget.getBoundingClientRect();
    const host = root.current!.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    move.current?.x(e.clientX - host.left);
    move.current?.y(e.clientY - host.top);
    const line = lineAt(rows[index].lines, x * longest);
    setReading(line ? { bar: index, line, x } : null);
  };
  const pick = (index: number) => (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const line = lineAt(rows[index].lines, ((e.clientX - box.left) / box.width) * longest);
    if (line) openTask(line.taskId);
  };

  return (
    <div className="pf scroll" ref={root} onPointerLeave={() => setReading(null)}>
      <header>
        <h2 className="room-title">Color you can prove.</h2>
        <p>
          <b>{report.totalVerified.toFixed(1)}</b> of {round1(report.totalClaimed)} claimed points have proof behind them. Open any piece to see why, or to challenge it.
        </p>
      </header>
      {tasks.length === 0 && <Empty title={tr('empty.proofTitle')} line={tr('empty.proofLine')} act={tr('empty.toBoard')} onAct={() => go('board')} color={HEX.verm} />}
      <div className="pf-bars" data-tour="bars" hidden={tasks.length === 0}>
        {rows.map((m, i) => {
          const p = person(m.member.id)!;
          return (
            <div className="pf-row" key={m.member.id}>
              <button
                type="button"
                className="pf-who"
                onClick={() => {
                  setMember(m.member.id);
                  go('report');
                }}
              >
                <img src={p.portrait} alt="" style={{ boxShadow: `0 0 0 3px ${p.hex}` }} />
                <span>
                  <b>{p.first}</b>
                  <small>{m.pendingTasks ? `${m.pendingTasks} without proof` : p.role}</small>
                </span>
              </button>
              <div className="pf-bar" onPointerMove={read(i)} onPointerLeave={() => setReading(null)} onClick={pick(i)}>
                <span className="pf-claim" style={{ width: `${(m.claimed / longest) * 100}%` }} />
                <canvas
                  ref={(el) => {
                    bars.current[i] = el;
                  }}
                  aria-hidden="true"
                />
                {marks(m.lines).map((at) => (
                  <i key={at} style={{ left: `${(at / longest) * 100}%` }} />
                ))}
              </div>
              <p className="pf-n">
                <b>{m.vcs.toFixed(1)}</b>
                <span>of {round1(m.claimed)}</span>
              </p>
            </div>
          );
        })}
      </div>
      <p className="pf-key">
        <i /> claimed
        <u /> proven
        <span>A bar is as long as the work somebody claims, and filled as far as it can be proven.</span>
      </p>
      <div className="pf-lens" ref={lensEl} data-on={reading !== null} aria-hidden="true">
        <div className="pf-lens-in">
          <div className="pf-glass">
            <canvas ref={lensCanvas} />
            {reading && (
              <div>
                <b>{shortTitle(reading.line.taskId, reading.line.title)}</b>
                {reading.line.pending ? (
                  <span>claimed {round1(reading.line.claimed)}, nothing proven</span>
                ) : (
                  <>
                    <span>
                      {reading.line.points} × {reading.line.confidence.toFixed(2)} × {reading.line.execution.toFixed(2)}
                    </span>
                    <strong>{round1(reading.line.verified).toFixed(1)}</strong>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="pf-hand">
            <Hand shape={HAND_C} ink={reading ? person(rows[reading.bar].member.id)!.ink : 'teal'} mirror />
          </div>
        </div>
      </div>
      <span className="sr-only" style={{ color: HEX.ink }}>
        {rows.map((m) => `${m.member.first}: ${m.vcs.toFixed(1)} of ${m.claimed}.`).join(' ')}
      </span>
    </div>
  );
}
