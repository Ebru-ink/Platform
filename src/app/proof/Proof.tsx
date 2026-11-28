import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { HEX } from '../../brand/palette.ts';
import { contributionReport, round1, type ContributionLine } from '../../engine/fairproof.ts';
import { pixelRatio, reducedMotion } from '../../ink/quality.ts';
import { barInk, ProofInk, type BarTarget } from '../../site/sections/proofInk.ts';
import { gsap, rise, useGSAP } from '../motion.ts';
import { useApp, usePerson, useT, useTeam } from '../store.ts';
import { Avatar, EmptyState, Button } from '../ui.tsx';
import './proof.css';

interface Reading {
  member: string;
  line: ContributionLine;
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

/**
 * Who has proven what: a bar per person, as long as the work they handed in and filled with their ink as far as its
 * proof shows it. Pointing at a piece says which task it is and how it counts, in a line above the bars (never on top
 * of them); pressing it opens the task.
 */
export function Proof() {
  const { tasks, openTask, setMember, go } = useApp();
  const team = useTeam();
  const t = useT();
  const person = usePerson();
  const report = useMemo(() => contributionReport(team, tasks), [team, tasks]);
  const rows = useMemo(() => [...report.members].sort((a, b) => b.claimed - a.claimed), [report]);
  const longest = Math.max(...rows.map((m) => m.claimed), 1);
  const root = useRef<HTMLDivElement>(null);
  const bars = useRef<(HTMLCanvasElement | null)[]>([]);
  const [reading, setReading] = useState<Reading | null>(null);
  const live = useRef({ rows, longest });
  live.current = { rows, longest };
  const handed = report.totalClaimed > 0;

  useEffect(() => {
    if (!handed) return;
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
      if (targets.some((x) => !x.canvas)) return;
      ink.draw(targets, null, Math.min(pixelRatio(), 1.5), still ? 1 : time, targets.map((x) => motion[x.member]));
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      ink.dispose();
    };
  }, [handed]);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      rise(q('.page-title')[0], 0.2);
      gsap.from(q('.pf-row'), { opacity: 0, y: 24, stagger: 0.07, duration: 0.8, delay: 0.25, clearProps: 'all' });
    },
    { scope: root },
  );

  const at = (index: number, e: { clientX: number; currentTarget: HTMLElement }) => {
    const box = e.currentTarget.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    const x = rtl ? (box.right - e.clientX) / box.width : (e.clientX - box.left) / box.width;
    return lineAt(rows[index].lines, x * longest);
  };
  const read = (index: number) => (e: PointerEvent<HTMLDivElement>) => {
    const line = at(index, e);
    setReading(line ? { member: rows[index].member.id, line } : null);
  };

  const p = reading ? person(reading.member) : undefined;
  return (
    <div className="pf scroll" ref={root}>
      <div className="page">
        <header className="page-head">
          <p className="eyebrow">{t('room.proof')}</p>
          <h1 className="page-title">{t('pr.title')}</h1>
          <p className="page-lead">{handed ? t('pr.lead', { v: round1(report.totalVerified), c: round1(report.totalClaimed) }) : t('pr.leadNone')}</p>
        </header>
        {!handed ? (
          <EmptyState title={t('empty.proofTitle')} line={t('empty.proofLine')} color={HEX.verm}>
            <Button onClick={() => go('board')}>{t('empty.toBoard')}</Button>
          </EmptyState>
        ) : (
          <>
            <p className="pf-reading" aria-live="polite">
              {reading ? (
                <>
                  <i style={{ background: p?.hex ?? HEX.bone }} aria-hidden="true" />
                  <b dir="auto">{reading.line.title}</b>
                  <span>
                    {reading.line.pending
                      ? t('pr.pieceWeak')
                      : t('pr.piece', { points: reading.line.points, proof: Math.round(reading.line.confidence * 100), check: Math.round(reading.line.execution * 100), n: round1(reading.line.verified) })}
                  </span>
                </>
              ) : (
                <span className="quiet">{t('pr.hint')}</span>
              )}
            </p>
            <div className="pf-bars card" data-tour="bars">
              {rows.map((m, i) => {
                const who = person(m.member.id)!;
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
                      <Avatar person={who} size={40} />
                      <span>
                        <b>{who.first}</b>
                        <small>{m.pendingTasks ? t('pr.weakTasks', { n: m.pendingTasks }) : t('pr.tasks', { n: m.tasksClosed })}</small>
                      </span>
                    </button>
                    <div
                      className="pf-bar"
                      role="button"
                      tabIndex={0}
                      aria-label={t('pr.barOf', { name: who.first, v: round1(m.vcs), c: round1(m.claimed) })}
                      onPointerMove={read(i)}
                      onPointerLeave={() => setReading(null)}
                      onClick={(e) => {
                        const line = at(i, e);
                        if (line) openTask(line.taskId);
                      }}
                    >
                      <span className="pf-claim" style={{ width: `${(m.claimed / longest) * 100}%` }} />
                      <canvas
                        ref={(el) => {
                          bars.current[i] = el;
                        }}
                        aria-hidden="true"
                      />
                      {marks(m.lines).map((x) => (
                        <i key={x} style={{ insetInlineStart: `${(x / longest) * 100}%` }} />
                      ))}
                    </div>
                    <p className="pf-n">
                      <b>{m.vcs.toFixed(1)}</b>
                      <span>{t('pr.of', { n: round1(m.claimed) })}</span>
                    </p>
                  </div>
                );
              })}
            </div>
            <p className="pf-key">
              <i aria-hidden="true" /> {t('pr.keyClaim')}
              <u aria-hidden="true" /> {t('pr.keyProof')}
              <span>{t('pr.keyWhy')}</span>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
