import type { Visual, VisualBar } from '../../live/kalem.ts';
import type { Key } from '../../i18n/index.ts';
import { useApp, usePerson, useT } from '../store.ts';
import './visuals.css';

const round1 = (n: number) => Math.round(n * 10) / 10;

function titleOf(t: ReturnType<typeof useT>, v: Visual): { title: string; sub: string } {
  const total = round1(v.total ?? 0);
  switch (v.kind) {
    case 'workload':
      return { title: t('kalem.visual.workload'), sub: t('kalem.visual.workloadSub', { n: v.balance ?? 0, total }) };
    case 'proof':
      return { title: t('kalem.visual.proof'), sub: t('kalem.visual.proofSub', { total }) };
    case 'progress':
      return { title: t('kalem.visual.progress'), sub: t('kalem.visual.progressSub', { total }) };
    case 'rubric':
      return { title: t('kalem.visual.rubric'), sub: t('kalem.visual.rubricSub', { total }) };
    case 'points':
      return { title: t('kalem.visual.points'), sub: t('kalem.visual.pointsSub', { total }) };
  }
}

function labelOf(t: ReturnType<typeof useT>, kind: Visual['kind'], bar: VisualBar): string {
  if (kind === 'progress') {
    const key = `kalem.visual.${bar.id || bar.label}` as Key;
    const translated = t(key);
    return translated === key ? bar.label : translated;
  }
  return bar.label;
}

function metricOf(t: ReturnType<typeof useT>, kind: Visual['kind'], bar: VisualBar): { main: string; detail?: string } {
  switch (kind) {
    case 'workload':
      return {
        main: `${Math.round(bar.value)}%`,
        detail: bar.extra ? t('kalem.visual.atRisk', { n: bar.extra }) : bar.max ? `${round1(bar.max)} pts` : undefined,
      };
    case 'proof':
      return {
        main: `${round1(bar.value)}/${round1(bar.max ?? 0)}`,
        detail: bar.extra ? t('kalem.visual.pending', { n: bar.extra }) : undefined,
      };
    case 'progress':
      return { main: `${Math.round(bar.value)}` };
    case 'rubric':
      return {
        main: `${Math.round(bar.value)}%`,
        detail: bar.extra ? t('kalem.visual.missing', { n: bar.extra }) : bar.max ? `${round1(bar.max)}` : undefined,
      };
    case 'points':
      return { main: t('task.points', { n: Math.round(bar.value) }) };
  }
}

function fillPct(kind: Visual['kind'], bar: VisualBar, maxVal: number): number {
  if (kind === 'workload') return Math.min(100, (bar.value / Math.max(200, maxVal)) * 100);
  if (kind === 'rubric') return Math.min(100, Math.max(0, bar.value));
  if (kind === 'points') return Math.min(100, (bar.value / Math.max(13, maxVal)) * 100);
  const denom = kind === 'proof' ? Math.max(bar.max ?? 0, maxVal, 1) : Math.max(bar.max ?? 0, 1);
  return Math.min(100, Math.max(0, (bar.value / denom) * 100));
}

/**
 * Verified visuals rendered directly from backend engine numbers: workload, proof, progress, rubric coverage, and
 * prepared effort points. Accessible as a semantic figure with plain-text fallback and RTL/dark-mode styling.
 */
export function VisualList({ visuals }: { visuals: Visual[] }) {
  if (!visuals.length) return null;
  return (
    <div className="kv-list">
      {visuals.map((v, i) => (
        <VisualCard key={`${v.kind}-${i}`} visual={v} />
      ))}
    </div>
  );
}

export function VisualCard({ visual }: { visual: Visual }) {
  const t = useT();
  const { setMember, go } = useApp();
  const person = usePerson();
  const { title, sub } = titleOf(t, visual);
  const maxVal = visual.bars.reduce((m, b) => Math.max(m, b.value, b.max ?? 0), 0);
  const evenMark = visual.kind === 'workload' ? (100 / Math.max(200, maxVal)) * 100 : null;
  const summary = visual.bars
    .map((b) => `${labelOf(t, visual.kind, b)} ${metricOf(t, visual.kind, b).main}`)
    .join(', ');

  const openBar = (bar: VisualBar) => {
    if ((visual.kind === 'workload' || visual.kind === 'proof') && bar.id) {
      setMember(bar.id);
      go(visual.kind === 'workload' ? 'guard' : 'proof');
    } else if (visual.kind === 'rubric') {
      go('rubric');
    } else if (visual.kind === 'progress') {
      go('board');
    }
  };

  return (
    <figure className="kv-card" data-kind={visual.kind} aria-label={t('kalem.visual.aria', { title, summary: summary || t('kalem.visual.empty') })}>
      <figcaption className="kv-head">
        <b>{title}</b>
        <small>{sub}</small>
      </figcaption>
      {visual.bars.length === 0 ? (
        <p className="kv-empty">{t('kalem.visual.empty')}</p>
      ) : (
        <ul className="kv-bars">
          {visual.bars.map((bar, idx) => {
            const label = labelOf(t, visual.kind, bar);
            const metric = metricOf(t, visual.kind, bar);
            const pct = fillPct(visual.kind, bar, maxVal);
            const claimPct = visual.kind === 'proof' && bar.max && maxVal > 0 ? Math.min(100, (bar.max / maxVal) * 100) : null;
            const clickable = visual.kind !== 'points';
            const ink = bar.id ? person(bar.id)?.hex : undefined;
            return (
              <li key={bar.id ?? bar.ref ?? idx} className="kv-row" data-status={bar.status ?? 'ok'}>
                <div className="kv-row-top">
                  {clickable ? (
                    <button type="button" className="kv-label" dir="auto" onClick={() => openBar(bar)}>
                      {label}
                    </button>
                  ) : (
                    <span className="kv-label" dir="auto">
                      {label}
                    </span>
                  )}
                  <span className="kv-num">
                    <b>{metric.main}</b>
                    {metric.detail && <small>{metric.detail}</small>}
                  </span>
                </div>
                <span className="kv-track" aria-hidden="true">
                  {claimPct !== null && <i className="kv-claim" style={{ width: `${Math.max(claimPct, bar.max ? 2 : 0)}%` }} />}
                  <i
                    className="kv-fill"
                    style={{ width: `${Math.max(pct, bar.value > 0 ? 3 : 0)}%`, ...(ink ? { '--c': ink } : {}) } as React.CSSProperties}
                  />
                  {evenMark !== null && <u className="kv-even" style={{ insetInlineStart: `${evenMark}%` }} />}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}
