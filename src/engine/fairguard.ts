/**
 * FairGuard — the project's work, shared fairly.
 *
 * Load model: the whole project, not one day. Every task a member holds counts for its points × their share, handed-in
 * work included (it was theirs to do); backlog is not planned yet, so it is left out. A member's load is that work
 * against an even share of the team's work:
 *   load(m) = work(m) ÷ (all the work ÷ members)
 * 100% is exactly an even share and 200% twice as much. Nobody has a fixed limit: only their place among teammates.
 *
 * Team balance = 100 × (1 − coefficient of variation of the loads). 100 means everyone holds the same share.
 *
 * The optimiser greedily searches single moves and 50/50 splits that respect
 * skills and locks, keeps only those that never create a new overload, and
 * stops as soon as the gain becomes marginal — the fewest moves that restore balance.
 *
 * Skills: a task moves only to someone who can do all of its skills. A split may also
 * go to someone who wants to learn the ones they lack: they pair with the owner, who
 * keeps half, so the work is shared and the strongest member is not handed everything.
 */
import type { Member, Skill, Task, Team } from './types.ts';

/** A quarter more than an even share is too much; a tenth more is worth watching. */
export const OVERLOAD = 1.25;
export const WARNING = 1.1;

export interface MemberForecast {
  member: Member;
  /** Points they hold across the project, each task by their share of it. */
  work: number;
  /** Their part of the team's work, 0..1. */
  share: number;
  /** Their work against an even share: 1 is exactly an even share. */
  load: number;
  /** Points of open work still to do. */
  remaining: number;
  /** Their open tasks at risk: overdue, or held while they carry too much. */
  atRisk: string[];
}

export interface Forecast {
  members: MemberForecast[];
  balance: number;
  tasksAtRisk: number;
  /** All the work on the board, in points. */
  total: number;
}

/** The member can do every skill the task needs (a task with no skills fits anyone). */
export function canDo(member: Member, task: Task): boolean {
  return task.skills.every((s) => member.skills.includes(s));
}

/**
 * The skills of the task the member would learn by pairing on it: empty when they can already do it all, or when it
 * needs a skill they neither have nor want to learn (then they cannot pair on it either).
 */
export function skillsToLearn(member: Member, task: Task): Skill[] {
  const missing = task.skills.filter((s) => !member.skills.includes(s));
  return missing.every((s) => (member.learning ?? []).includes(s)) ? missing : [];
}

export function remainingEffort(task: Task): number {
  if (task.status === 'done') return 0;
  const progress = task.progress ?? 0;
  return task.points * (1 - progress);
}

const isOpen = (t: Task) => t.status !== 'done' && t.status !== 'backlog';
/** Work that counts: everything planned, done or not. */
const counts = (t: Task) => t.status !== 'backlog';

/** The same arithmetic in the Go and Rust engines, so Kalem, the apps and the board never disagree about a load. */
export function forecast(team: Team, tasks: Task[]): Forecast {
  const planned = tasks.filter(counts);
  const held = (member: Member) =>
    planned.map((task) => ({ task, share: task.assignees.find((a) => a.member === member.id)?.share ?? 0 })).filter((x) => x.share > 0);
  const works = team.members.map((member) => held(member).reduce((sum, { task, share }) => sum + task.points * share, 0));
  //the work the team holds now (a task nobody owns yet is nobody's share)
  const total = works.reduce((sum, w) => sum + w, 0);
  const even = team.members.length ? total / team.members.length : 0;

  const members = team.members.map((member, i) => {
    const owned = held(member);
    const work = works[i];
    const load = even > 0 ? work / even : 0;
    const open = owned.filter(({ task }) => isOpen(task));
    const remaining = open.reduce((sum, { task, share }) => sum + remainingEffort(task) * share, 0);
    // a task is at risk when it is late, or when its owner holds too much to give it the time it needs
    const atRisk = open.filter(({ task }) => task.due < team.today || load > OVERLOAD).map(({ task }) => task.id);
    return { member, work, share: total > 0 ? work / total : 0, load, remaining, atRisk } satisfies MemberForecast;
  });

  return {
    members,
    balance: balanceScore(members.map((m) => m.load)),
    tasksAtRisk: new Set(members.flatMap((m) => m.atRisk)).size,
    total,
  };
}

export function balanceScore(loads: number[]): number {
  if (!loads.length) return 100;
  const mean = loads.reduce((a, b) => a + b, 0) / loads.length;
  if (mean === 0) return 100;
  const variance = loads.reduce((acc, l) => acc + (l - mean) ** 2, 0) / loads.length;
  const cv = Math.sqrt(variance) / mean;
  return Math.round(100 * Math.max(0, 1 - cv));
}

export interface Lowest {
  ids: string[];
  /** The share as a person reads it, in whole percent. */
  percent: number;
  /** Two or more people, all on the same percent. */
  all: boolean;
}

/** Who holds the least, judged by the whole percents people see, so a tie is never reported as one name. */
export function lowestHolders(shares: { id: string; share: number }[]): Lowest | null {
  if (!shares.length) return null;
  const percents = shares.map((s) => ({ id: s.id, percent: Math.round(s.share * 100) }));
  const percent = Math.min(...percents.map((p) => p.percent));
  const ids = percents.filter((p) => p.percent === percent).map((p) => p.id);
  return { ids, percent, all: shares.length > 1 && ids.length === shares.length };
}

export interface Alert {
  member: Member;
  /** Their load: 1.5 is half again an even share. */
  ratio: number;
  /** The least-loaded teammate, for context. */
  roomWith: Member;
  roomRatio: number;
}

export function alerts(f: Forecast): Alert[] {
  if (!f.members.length) return [];
  const calmest = [...f.members].sort((a, b) => a.load - b.load)[0];
  return f.members
    .filter((m) => m.load > OVERLOAD)
    .sort((a, b) => b.load - a.load)
    .map((m) => ({ member: m.member, ratio: m.load, roomWith: calmest.member, roomRatio: calmest.load }));
}

export interface Suggestion {
  kind: 'move' | 'split';
  taskId: string;
  taskTitle: string;
  from: string;
  to: string;
  /** Share handed to `to` (1 for a move). */
  share: number;
  points: number;
  balanceBefore: number;
  balanceAfter: number;
  reasons: string[];
}

export interface Plan {
  before: Forecast;
  after: Forecast;
  suggestions: Suggestion[];
  tasks: Task[];
}

/** People approve every move, so there are few of them, and each has to be worth it. */
const MIN_GAIN = 3;
const MAX_MOVES = 3;

export function planRebalance(team: Team, tasks: Task[], { moves = MAX_MOVES, gain: least = MIN_GAIN, everybody = false } = {}): Plan {
  const before = forecast(team, tasks);
  if (team.members.length < 2) return { before, after: before, suggestions: [], tasks };
  let current = tasks;
  let currentForecast = before;
  const suggestions: Suggestion[] = [];

  for (let step = 0; step < moves; step += 1) {
    const ranked = [...currentForecast.members].sort((a, b) => b.load - a.load);
    const target = ranked[0];
    if (!target) break;
    const anyOverload = ranked.some((m) => m.load > OVERLOAD);

    let best: { suggestion: Suggestion; tasks: Task[]; forecast: Forecast } | null = null;
    // Usually only the busiest person is relieved; a first draft of a plan looks at everybody.
    const givers = everybody ? ranked : [target];
    for (const candidate of givers.flatMap((giver) => candidateMoves(team, current, giver))) {
      const nextTasks = applySuggestion(current, candidate);
      const next = forecast(team, nextTasks);
      const was = new Map(currentForecast.members.map((m) => [m.member.id, m.load]));
      // a move may not leave anyone else over the line and heavier than the person it relieves
      const relieved = next.members.find((m) => m.member.id === target.member.id)!.load;
      const createsOverload = next.members.some(
        (m) => m.member.id !== target.member.id && m.load > OVERLOAD && m.load > was.get(m.member.id)! + 1e-9 && m.load > relieved + 1e-9,
      );
      if (createsOverload) continue;
      if (!best || next.balance > best.forecast.balance) {
        best = {
          suggestion: { ...candidate, balanceBefore: currentForecast.balance, balanceAfter: next.balance },
          tasks: nextTasks,
          forecast: next,
        };
      }
    }
    if (!best) break;
    const gain = best.forecast.balance - currentForecast.balance;
    if (gain <= 0) break;
    if (gain < least && !anyOverload) break;
    best.suggestion.reasons = explainMove(team, current, best.suggestion, currentForecast, best.forecast);
    suggestions.push(best.suggestion);
    current = best.tasks;
    currentForecast = best.forecast;
  }

  return { before, after: currentForecast, suggestions, tasks: current };
}

export interface OwnerIdea {
  taskId: string;
  taskTitle: string;
  member: string;
  reasons: string[];
}

/**
 * An owner for every open task that has none: somebody who can do it, with the most room. When nobody can, somebody
 * who wants to learn what it needs comes before somebody who does not.
 */
export function planOwners(team: Team, tasks: Task[]): { ideas: OwnerIdea[]; tasks: Task[] } {
  const ideas: OwnerIdea[] = [];
  if (!team.members.length) return { ideas, tasks };
  let current = tasks;
  // The heaviest task first, so the light ones can fill what is left.
  const orphans = tasks
    .filter((t) => t.status !== 'done' && t.status !== 'backlog' && t.assignees.length === 0)
    .sort((a, b) => b.points - a.points || a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
  for (const task of orphans) {
    const able = team.members.filter((m) => canDo(m, task));
    const learners = able.length ? [] : team.members.filter((m) => skillsToLearn(m, task).length > 0);
    const before = forecast(team, current);
    const ranked = (able.length ? able : learners.length ? learners : team.members)
      .map((member) => {
        const next = current.map((t) => (t.id === task.id ? { ...t, assignees: [{ member: member.id, share: 1 }] } : t));
        const f = forecast(team, next);
        return { member, next, load: f.members.find((m) => m.member.id === member.id)!.load, balance: f.balance };
      })
      .sort((a, b) => a.load - b.load || b.balance - a.balance);
    const best = ranked[0];
    const was = before.members.find((m) => m.member.id === best.member.id)!.load;
    const why = able.length
      ? `${best.member.first} has the skills`
      : learners.length
        ? `Nobody can do it yet; ${best.member.first} wants to learn ${skillsToLearn(best.member, task).join(', ')}`
        : `Nobody has all the skills; ${best.member.first} has the most room`;
    ideas.push({ taskId: task.id, taskTitle: task.title, member: best.member.id, reasons: [why, `${pct(was)} to ${pct(best.load)} of an even share`] });
    current = best.next;
  }
  return { ideas, tasks: current };
}

function candidateMoves(team: Team, tasks: Task[], target: MemberForecast): Suggestion[] {
  const out: Suggestion[] = [];
  const owned = tasks.filter(
    (t) =>
      t.status !== 'done' &&
      t.status !== 'backlog' &&
      t.assignees.length === 1 &&
      t.assignees[0].member === target.member.id,
  );
  for (const task of owned) {
    for (const mate of team.members) {
      if (mate.id === target.member.id) continue;
      const able = canDo(mate, task);
      // Someone who lacks a skill may still pair on it, when it is one they want to learn.
      if (!able && skillsToLearn(mate, task).length === 0) continue;
      const base = {
        taskId: task.id,
        taskTitle: task.title,
        from: target.member.id,
        to: mate.id,
        points: task.points,
        balanceBefore: 0,
        balanceAfter: 0,
        reasons: [] as string[],
      };
      if (able && !task.locked && task.status === 'todo') out.push({ ...base, kind: 'move', share: 1 });
      if (task.points >= 3) out.push({ ...base, kind: 'split', share: 0.5 });
    }
  }
  return out;
}

export function applySuggestion(tasks: Task[], s: Suggestion): Task[] {
  return tasks.map((task) => {
    if (task.id !== s.taskId) return task;
    if (s.kind === 'move') return { ...task, assignees: [{ member: s.to, share: 1 }] };
    return {
      ...task,
      assignees: [
        { member: s.from, share: 1 - s.share },
        { member: s.to, share: s.share },
      ],
    };
  });
}

function explainMove(team: Team, tasks: Task[], s: Suggestion, before: Forecast, after: Forecast): string[] {
  const name = (id: string) => team.members.find((m) => m.id === id)?.first ?? id;
  const loadOf = (f: Forecast, id: string) => f.members.find((m) => m.member.id === id)!.load;
  const task = s.taskTitle;
  const mate = team.members.find((m) => m.id === s.to);
  const source = tasks.find((t) => t.id === s.taskId);
  const learn = s.kind === 'split' && mate && source ? skillsToLearn(mate, source) : [];
  const skill =
    s.kind === 'move'
      ? `${name(s.to)} has the skills for ${task}`
      : learn.length
        ? `${name(s.to)} wants to learn ${learn.join(', ')} and pairs with ${name(s.from)} on ${task}`
        : `${name(s.to)} can pair on ${task}`;
  return [
    skill,
    `${name(s.from)}: ${pct(loadOf(before, s.from))} → ${pct(loadOf(after, s.from))} of an even share`,
    `${name(s.to)}: ${pct(loadOf(before, s.to))} → ${pct(loadOf(after, s.to))} of an even share`,
  ];
}

export function pct(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export type UnmovableReason = 'done' | 'shared' | 'locked' | 'started' | 'small' | 'skills';

/** Explains why no automatic rebalance move exists for an overloaded member. */
export function whyUnmovable(team: Team, tasks: Task[], memberId: string): UnmovableReason[] {
  const held = tasks.filter((t) => t.status !== 'backlog' && t.assignees.some((a) => a.member === memberId));
  const open = held.filter((t) => t.status !== 'done');
  if (!open.length) return held.length ? ['done'] : [];
  const solo = open.filter((t) => t.assignees.length === 1);
  if (!solo.length) return ['shared'];
  const reasons = new Set<UnmovableReason>();
  const others = team.members.filter((m) => m.id !== memberId);
  for (const task of solo) {
    const able = others.some((m) => canDo(m, task));
    const pairable = able || others.some((m) => skillsToLearn(m, task).length > 0);
    if (!pairable) {
      reasons.add('skills');
      continue;
    }
    if (task.locked) reasons.add('locked');
    if (task.status !== 'todo') reasons.add('started');
    if (task.points < 3) reasons.add('small');
  }
  return [...reasons];
}
