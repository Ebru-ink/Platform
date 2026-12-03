import { useMemo, useRef, useState } from 'react';
import { HEX } from '../../brand/palette.ts';
import { contributionReport, round1, type ContributionLine } from '../../engine/fairproof.ts';
import { rise, useGSAP, gsap } from '../motion.ts';
import { useApp, usePerson, useT, useTeam } from '../store.ts';
import { Avatar, EmptyState, Button } from '../ui.tsx';
import { KalemAsk } from '../kalem/KalemAsk.tsx';
import './proof.css';

interface Reading {
  member: string;
  line: ContributionLine;
}

/**
 * Who has proven what: a bar per person, as long as the work they handed in (on one scale for everybody), made of one
 * piece per task. The solid part of a piece is what its proof shows; the striped rest still waits for proof or a
 * teammate's check. Pointing at a piece says which task it is in a line above the bars; pressing it opens the task.
 * Plain HTML, so the numbers show on every machine.
 */
export function Proof() {
  const { tasks, openTask, setMember, go } = useApp();
  const team = useTeam();
  const t = useT();
  const person = usePerson();
  const report = useMemo(() => contributionReport(team, tasks), [team, tasks]);
  const rows = useMemo(() => [...report.members].sort((a, b) => b.claimed - a.claimed || b.vcs - a.vcs), [report]);
  const longest = Math.max(...rows.map((m) => m.claimed), 1);
  const root = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const handed = report.totalClaimed > 0;
  const waiting = rows.reduce((s, m) => s + m.pendingTasks, 0);
  const share = handed ? Math.round((report.totalVerified / report.totalClaimed) * 100) : 0;

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      rise(q('.page-title')[0], 0.2);
      const from = document.documentElement.dir === 'rtl' ? '100% 50%' : '0% 50%';
      gsap.from(q('.pf-fill'), { scaleX: 0, transformOrigin: from, stagger: 0.06, duration: 0.9, delay: 0.2, ease: 'expo.out', clearProps: 'transform' });
    },
    { scope: root, dependencies: [handed] },
  );

  const p = reading ? person(reading.member) : undefined;
  return (
    <div className="pf scroll" ref={root}>
      <div className="page">
        <header className="page-head page-head-row">
          <div>
            <p className="eyebrow">{t('room.proof')}</p>
            <h1 className="page-title">{t('pr.title')}</h1>
            <p className="page-lead">{handed ? t('pr.lead', { v: round1(report.totalVerified), c: round1(report.totalClaimed) }) : t('pr.leadNone')}</p>
          </div>
          {handed && <KalemAsk question={t('kalem.start3')} />}
        </header>
        {!handed ? (
          <EmptyState title={t('empty.proofTitle')} line={t('empty.proofLine')} color={HEX.verm}>
            <Button onClick={() => go('board')}>{t('empty.toBoard')}</Button>
          </EmptyState>
        ) : (
          <>
            <dl className="stats">
              <div>
                <dt>{t('pr.statProven')}</dt>
                <dd>
                  {share}
                  <small>%</small>
                </dd>
              </div>
              <div>
                <dt>{t('pr.statPoints')}</dt>
                <dd>
                  {round1(report.totalVerified)}
                  <small>{t('pr.of', { n: round1(report.totalClaimed) })}</small>
                </dd>
              </div>
              <div>
                <dt>{t('pr.statWaiting')}</dt>
                <dd data-tone={waiting ? 'warn' : undefined}>{waiting}</dd>
              </div>
            </dl>
            <section className="card pf-card" data-tour="bars">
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
              <ul className="pf-rows">
                {rows.map((m) => {
                  const who = person(m.member.id)!;
                  return (
                    <li className="pf-row" key={m.member.id} style={{ '--c': who.hex } as React.CSSProperties}>
                      <button
                        type="button"
                        className="pf-who"
                        onClick={() => {
                          setMember(m.member.id);
                          go('report');
                        }}
                      >
                        <Avatar person={who} size={36} />
                        <span>
                          <b>{who.first}</b>
                          <small>{m.claimed === 0 ? t('pr.nothing') : m.pendingTasks ? t('pr.weakTasks', { n: m.pendingTasks }) : t('pr.tasks', { n: m.tasksClosed })}</small>
                        </span>
                      </button>
                      <div className="pf-track">
                        {m.claimed === 0 ? (
                          <span className="pf-none">{t('pr.noneYet')}</span>
                        ) : (
                          <div className="pf-fill" style={{ width: `${(m.claimed / longest) * 100}%` }}>
                            {m.lines.map((line) => (
                              <button
                                key={line.taskId}
                                type="button"
                                className="pf-piece"
                                style={{ flexGrow: line.claimed, '--proven': `${line.claimed ? (line.verified / line.claimed) * 100 : 0}%` } as React.CSSProperties}
                                data-pending={line.pending || undefined}
                                aria-label={`${line.title}: ${t('pr.of', { n: round1(line.claimed) })}, ${round1(line.verified)}`}
                                onPointerEnter={() => setReading({ member: m.member.id, line })}
                                onFocus={() => setReading({ member: m.member.id, line })}
                                onPointerLeave={() => setReading(null)}
                                onBlur={() => setReading(null)}
                                onClick={() => openTask(line.taskId)}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                      <p className="pf-n">
                        <b>{m.vcs.toFixed(1)}</b>
                        <span>{t('pr.of', { n: round1(m.claimed) })}</span>
                      </p>
                    </li>
                  );
                })}
              </ul>
              <p className="pf-key">
                <span>
                  <i aria-hidden="true" /> {t('pr.keyProof')}
                </span>
                <span>
                  <u aria-hidden="true" /> {t('pr.keyClaim')}
                </span>
              </p>
            </section>
            <p className="fine">{t('pr.keyWhy')}</p>
          </>
        )}
      </div>
    </div>
  );
}
