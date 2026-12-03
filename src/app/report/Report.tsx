import { useEffect, useMemo, useRef, useState } from 'react';
import { HEX, tints } from '../../brand/palette.ts';
import { contributionReport, proveTask, round1 } from '../../engine/fairproof.ts';
import { forecast } from '../../engine/fairguard.ts';
import type { Task } from '../../engine/types.ts';
import { formatDay, formatDayMonth, type Key } from '../../i18n/index.ts';
import { inkState, type Drop } from '../../ink/Marble.ts';
import { inkTexture } from '../../ink/texture.ts';
import { gsap, rise, useGSAP } from '../motion.ts';
import { useApp, usePeople, usePerson, useT, useTeam } from '../store.ts';
import { KalemAsk } from '../kalem/KalemAsk.tsx';
import { Button } from '../ui.tsx';
import './report.css';

/** Where a piece of finished work stands, in the open language. */
function stateKey(task: Task): Key {
  if (task.status !== 'done') return 'report.notHanded';
  if (task.execution.accepted) return 'report.accepted';
  return task.execution.reviewedBy ? 'report.reviewed' : 'report.waiting';
}

/** One person's share as a print: every proven task is a drop of their ink. */
function print(id: string, hex: string, areas: number[]): Promise<string> {
  return inkTexture(`report-${id}-${hex}-${areas.map((a) => a.toFixed(1)).join('-')}`, 900, 360, () => {
    const total = areas.reduce((s, a) => s + a, 0) || 1;
    const drops: Drop[] = [];
    let x = -1.1;
    areas.forEach((a, i) => {
      const w = (a / total) * 2.2;
      const r = Math.max(0.1, Math.sqrt(a / total) * 0.34);
      for (let k = 0; k < 4; k += 1) drops.push({ x: x + w / 2, y: 0.12 * Math.sin(i * 2.2), r: r * (1 - k * 0.22), c: [1, 5, 2, 4][(k + i) % 4] });
      x += w;
    });
    return inkState({ palette: tints(hex), drops, warp: [0.34, 1.1, 0.4, 0.2], vortices: [{ x: -0.5, y: 0, r: 0.4, a: 1.8 }, { x: 0.6, y: 0.05, r: 0.42, a: -1.9 }], vein: [0.014, 0.8, 1.8], grain: 0.02 });
  });
}

/** What a teacher can keep: one page for one person, with the reasons on it. */
export function Report() {
  const { tasks, member, setMember, openTask, live, lang } = useApp();
  const t = useT();
  const comma = lang === 'ar' ? '، ' : ', ';
  const team = useTeam();
  const people = usePeople();
  const person = usePerson();
  const root = useRef<HTMLDivElement>(null);
  const [art, setArt] = useState<string | null>(null);
  const report = useMemo(() => contributionReport(team, tasks), [team, tasks]);
  const f = useMemo(() => forecast(team, tasks), [team, tasks]);
  const m = report.members.find((x) => x.member.id === member)!;
  const p = person(member)!;
  const load = f.members.find((x) => x.member.id === member)!.peak;
  const lines = m.lines.map((l) => ({ ...l, task: tasks.find((t) => t.id === l.taskId)! }));
  const open = tasks.filter((t) => t.status !== 'done' && t.status !== 'backlog' && t.assignees.some((a) => a.member === member));

  useEffect(() => {
    let stale = false;
    setArt(null);
    print(member, p?.hex ?? '#f4ece0', m.lines.filter((l) => l.verified > 0).map((l) => l.verified))
      .then((url) => !stale && setArt(url))
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [member, m]);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      rise(q('.rp-name')[0], 0.15);
      gsap.from(q('.rp-page'), { y: 90, rotate: 1.4, opacity: 0, duration: 1 });
    },
    { scope: root, dependencies: [member], revertOnUpdate: true },
  );

  return (
    <div className="rp scroll" ref={root}>
      <div className="page rp-wrap">
      <header className="page-head page-head-row rp-head">
        <div>
          <p className="eyebrow">{t('room.report')}</p>
          <h1 className="page-title">{t('report.title')}</h1>
          <p className="page-lead">{t('report.lead')}</p>
        </div>
        <div className="rp-head-act">
          <Button tone="secondary" onClick={() => window.print()}>
            {t('report.print')}
          </Button>
          <KalemAsk question={t('kalem.askReport', { name: p.first })} />
        </div>
      </header>
      <div className="rp-pick" role="radiogroup" aria-label={t('report.person')} data-tour="people">
        {people.map((x) => (
          <button key={x.id} type="button" role="radio" aria-checked={x.id === member} style={{ '--c': x.hex } as React.CSSProperties} onClick={() => setMember(x.id)}>
            <img src={x.portrait} alt="" />
            {x.first}
          </button>
        ))}
      </div>
      <article className="rp-page" style={{ '--c': p.hex } as React.CSSProperties} data-tour="page">
        <div className="rp-art" style={{ backgroundColor: p.hex, backgroundImage: art ? `url(${art})` : undefined }}>
          <img src={p.portrait} alt="" />
        </div>
        <header>
          <div>
            <h2 className="rp-name" key={member}>
              {p.name}
            </h2>
            <p>
              {live ? live.name : `${p.role}, ${team.name}`}.{' '}
              {t('report.period', { from: formatDayMonth(lang, live ? (tasks.map((x) => x.start ?? x.due).sort()[0] ?? team.today) : '2026-11-03'), to: formatDay(lang, team.today) })}
            </p>
          </div>
          <dl>
            <div>
              <dd>{m.vcs.toFixed(1)}</dd>
              <dt>{t('report.proven', { n: round1(m.claimed) })}</dt>
            </div>
            <div>
              <dd>{Math.round(m.share * 100)}%</dd>
              <dt>{t('report.share')}</dt>
            </div>
            <div>
              <dd>{Math.round(load.ratio * 100)}%</dd>
              <dt>{t('report.hardest')}</dt>
            </div>
          </dl>
        </header>
        <table>
          <caption className="sr-only">{t('report.work')}</caption>
          <thead>
            <tr>
              <th>{t('report.work')}</th>
              <th>{t('report.evidence')}</th>
              <th>{t('report.why')}</th>
              <th>{t('report.provenCol')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.taskId} data-empty={l.pending} onClick={() => openTask(l.taskId)}>
                <td>
                  <button type="button" dir="auto">
                    {l.title.replace(' — ', ', ')}
                  </button>
                  <small>{t(stateKey(l.task))}</small>
                </td>
                <td>{l.task.evidence.length ? [...new Set(l.task.evidence.map((e) => t(`kind.${e.kind}` as Key)))].join(comma) : t('report.none')}</td>
                <td>
                  {l.pending ? t('report.tooLittle') : `${l.points} × ${l.confidence.toFixed(2)} × ${l.execution.toFixed(2)}`}
                  {l.share < 1 && `${comma}${t('report.shareOf', { n: Math.round(l.share * 100) })}`}
                </td>
                <td>
                  <b>{l.verified.toFixed(1)}</b>
                  <span className="rp-bar" aria-hidden="true">
                    <i style={{ width: `${Math.min(100, (l.verified / Math.max(l.points * l.share, 0.1)) * 100)}%` }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {open.length > 0 && (
          <p className="rp-open">
            <b>{t('report.open')}</b> {open.map((x) => x.title.replace(' — ', ', ')).join(lang === 'ar' ? '؛ ' : '; ')}.
          </p>
        )}
        <footer>
          <p>{t('report.method')}</p>
          <p>
            {live ? '' : `${t('report.sample')} `}
            {t('report.count', { n: tasks.filter((x) => x.status === 'done' && proveTask(x).verified > 0).length })}
          </p>
        </footer>
      </article>
      </div>
      <span className="sr-only" style={{ color: HEX.ink }}>
        {p.name}
      </span>
    </div>
  );
}
