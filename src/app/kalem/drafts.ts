import { formatDay, type Key, type Lang } from '../../i18n/index.ts';
import type { FieldChange } from './KalemField.tsx';

/** A day as forms and Kalem write it (YYYY-MM-DD). */
export const isDay = (s: string | null | undefined): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));

/** A task's own fields as Kalem filled them (null: it could not tell, or left it). */
export interface TaskDraft {
  title: string | null;
  notes: string | null;
  points: number | null;
  due: string | null;
  note?: string;
}

/** A task as its form holds it now. */
export interface TaskFields {
  title: string;
  notes: string;
  points: number | null;
  due: string | null;
}

/** What Kalem would change in a task, before and after; the new-task line and the task sheet show it the same way. */
export function taskChanges(d: TaskDraft, now: TaskFields, t: (key: Key, vars?: Record<string, string | number>) => string, lang: Lang): FieldChange[] {
  const out: FieldChange[] = [];
  if (d.title && d.title !== now.title) out.push({ key: 'title', label: t('board.taskTitle'), was: now.title || undefined, now: d.title });
  if (d.notes && d.notes !== now.notes) out.push({ key: 'notes', label: t('task.notes'), was: now.notes || undefined, now: d.notes });
  if (d.points && d.points !== now.points) out.push({ key: 'points', label: t('task.size'), was: now.points ? t('task.points', { n: now.points }) : undefined, now: t('task.points', { n: d.points }) });
  if (isDay(d.due) && d.due !== now.due) out.push({ key: 'due', label: t('task.due'), was: isDay(now.due) ? formatDay(lang, now.due) : undefined, now: formatDay(lang, d.due) });
  return out;
}
