import { formatDay } from '../../i18n/index.ts';
import { useApp, useT } from '../store.ts';
import { isDay } from './drafts.ts';

// tasks parsed from a brief
export function TaskList({ tasks }: { tasks: { title: string; points: number; due: string | null }[] }) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  return (
    <ul className="kf-tasks">
      {tasks.map((x, i) => (
        <li key={i}>
          <span dir="auto">{x.title}</span>
          <b>
            {t('task.points', { n: x.points })}
            {isDay(x.due) && ` · ${formatDay(lang, x.due)}`}
          </b>
        </li>
      ))}
    </ul>
  );
}

// rubric criteria parsed from a draft
export function CriteriaList({ criteria }: { criteria: { name: string; marks: number; asks: string }[] }) {
  const t = useT();
  return (
    <ul className="kf-tasks">
      {criteria.map((c, i) => (
        <li key={i} data-wide={c.asks ? true : undefined}>
          <span dir="auto">
            {c.name}
            {c.asks && <small dir="auto">{c.asks}</small>}
          </span>
          <b>{t('kf.marks', { n: c.marks })}</b>
        </li>
      ))}
    </ul>
  );
}
