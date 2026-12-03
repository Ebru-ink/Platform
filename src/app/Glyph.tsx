import type { Task } from '../engine/types.ts';
import type { Key } from '../i18n/index.ts';
import { stageOf } from './rights.ts';
import { useT } from './store.ts';

/** The slice of a circle from twelve o'clock, clockwise, for a share between 0 and 1. */
function slice(share: number, r: number, c = 8): string {
  if (share >= 1) return `M${c} ${c - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}Z`;
  const a = share * 2 * Math.PI;
  const x = c + r * Math.sin(a);
  const y = c - r * Math.cos(a);
  return `M${c} ${c}V${c - r}A${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${x.toFixed(3)} ${y.toFixed(3)}Z`;
}

/**
 * Where a task stands, as one small mark that reads at a glance: an empty ring to do, a ring filling as the work goes,
 * a full one when it is handed in and waits for a check, a check once a teammate accepted it. Late work rings red.
 */
export function StatusGlyph({ task, late }: { task: Task; late?: boolean }) {
  const t = useT();
  const stage = stageOf(task);
  const label = t(`stage.${stage}` as Key);
  const going = Math.max(0.2, Math.min(0.85, task.progress ?? 0.2));
  return (
    <svg className="glyph" viewBox="0 0 16 16" data-stage={stage} data-late={late || undefined} role="img" aria-label={label}>
      <title>{label}</title>
      <circle className="glyph-ring" cx="8" cy="8" r="6.4" />
      {stage === 'doing' && <path className="glyph-fill" d={slice(going, 3.6)} />}
      {stage === 'handed' && <path className="glyph-fill" d={slice(1, 3.6)} />}
      {stage === 'accepted' && <path className="glyph-check" d="M5.2 8.3l1.9 1.9 3.8-4.2" />}
    </svg>
  );
}
