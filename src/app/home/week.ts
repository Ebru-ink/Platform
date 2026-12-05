import { toDay } from '../../engine/calendar.ts';
import { alerts, forecast, OVERLOAD, WARNING, type Alert } from '../../engine/fairguard.ts';
import type { Task, Team } from '../../engine/types.ts';
import { formatShortDay, type Key, type Lang } from '../../i18n/index.ts';
import type { Person } from '../people.ts';

type T = (key: Key, vars?: Record<string, string | number>) => string;

/** What one person holds of the whole project; 1 is exactly an even share. */
export interface Load {
  id: string;
  ratio: number;
}

export interface Week {
  loads: Load[];
  balance: number;
  worst: Alert | undefined;
}

export function weekOf(team: Team, people: Person[], tasks: Task[]): Week {
  const f = forecast(team, tasks);
  return {
    loads: people.map((p) => ({ id: p.id, ratio: f.members.find((m) => m.member.id === p.id)?.load ?? 0 })),
    balance: f.balance,
    worst: alerts(f)[0],
  };
}

export const isOpen = (t: Task) => t.status !== 'done' && t.status !== 'backlog';

/** Open work in the order in which it has to be ready. */
export function nextUp(tasks: Task[], who: string | null): Task[] {
  return tasks
    .filter((t) => isOpen(t) && (!who || t.assignees.some((a) => a.member === who)))
    .sort((a, b) => toDay(a.due) - toDay(b.due) || b.points - a.points || a.id.localeCompare(b.id));
}

export const shortTitle = (t: Task) => t.title.replace(' — ', ', ');
export const dayOf = (lang: Lang, t: Task) => formatShortDay(lang, t.due);

/** How far a task is, in a word or two. */
export function stateOf(t: T, task: Task): string {
  return task.status === 'doing' || task.status === 'review' ? t('week.doing') : t('week.todo');
}

/** How a load feels, in a word or two. */
export function feel(t: T, ratio: number): string {
  if (ratio > OVERLOAD) return t('week.over', { n: Math.round((ratio - 1) * 100) });
  if (ratio > WARNING) return t('week.full');
  if (ratio < 0.75) return t('week.room');
  return t('week.fine');
}
