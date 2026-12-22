import { formatDay, type Key, type Lang } from '../../i18n/index.ts';
import type { FieldChange } from './KalemField.tsx';

// validates yyyy-mm-dd date strings
export const isDay = (s: string | null | undefined): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));

// drafted task fields (null means unchanged)
export interface TaskDraft {
  title: string | null;
  notes: string | null;
  points: number | null;
  due: string | null;
  note?: string;
}

export interface TaskFields {
  title: string;
  notes: string;
  points: number | null;
  due: string | null;
}

// builds field diffs between a task draft and current form values
export function taskChanges(d: TaskDraft, now: TaskFields, t: (key: Key, vars?: Record<string, string | number>) => string, lang: Lang): FieldChange[] {
  const out: FieldChange[] = [];
  if (d.title && d.title !== now.title) out.push({ key: 'title', label: t('board.taskTitle'), was: now.title || undefined, now: d.title });
  if (d.notes && d.notes !== now.notes) out.push({ key: 'notes', label: t('task.notes'), was: now.notes || undefined, now: d.notes });
  if (d.points && d.points !== now.points) out.push({ key: 'points', label: t('task.size'), was: now.points ? t('task.points', { n: now.points }) : undefined, now: t('task.points', { n: d.points }) });
  if (isDay(d.due) && d.due !== now.due) out.push({ key: 'due', label: t('task.due'), was: isDay(now.due) ? formatDay(lang, now.due) : undefined, now: formatDay(lang, d.due) });
  return out;
}
