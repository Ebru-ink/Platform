// fairguard: project-wide workload balance and greedy rebalance planner.
// load(m) = held points / (team points / members); balance = 100 * (1 - cv).
// moves require matching skills; 50/50 splits also allow members learning missing skills.
import type { Member, Skill, Task, Team } from './types.ts';

// load thresholds relative to an even share (1.0)
export const OVERLOAD = 1.25;
export const WARNING = 1.1;

export interface MemberForecast {
  member: Member;
  // total points held across planned tasks
  work: number;
  // fraction of total team points (0..1)
  share: number;
  // load relative to an even share (1 = even)
  load: number;
  // remaining open effort points
  remaining: number;
  // open task ids overdue or held while overloaded
  atRisk: string[];
}

export interface Forecast {
  members: MemberForecast[];
  balance: number;
  tasksAtRisk: number;
  // total planned points on the board
  total: number;
}

// true if member has all required task skills
export function canDo(member: Member, task: Task): boolean {
  return task.skills.every((s) => member.skills.includes(s));
}

// missing task skills that member is learning (empty if none or unpairable)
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
// planned tasks (excludes backlog)
const counts = (t: Task) => t.status !== 'backlog';

// matches the go and rust forecast math
export function forecast(team: Team, tasks: Task[]): Forecast {
  const planned = tasks.filter(counts);
  const held = (member: Member) =>
    planned.map((task) => ({ task, share: task.assignees.find((a) => a.member === member.id)?.share ?? 0 })).filter((x) => x.share > 0);
  const works = team.members.map((member) => held(member).reduce((sum, { task, share }) => sum + task.points * share, 0));
  // only assigned work counts toward team total
  const total = works.reduce((sum, w) => sum + w, 0);
  const even = team.members.length ? total / team.members.length : 0;

  const members = team.members.map((member, i) => {
    const owned = held(member);
    const work = works[i];
    const load = even > 0 ? work / even : 0;
    const open = owned.filter(({ task }) => isOpen(task));
    const remaining = open.reduce((sum, { task, share }) => sum + remainingEffort(task) * share, 0);
    // at risk if overdue or owner is overloaded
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
  // rounded whole-percent share
  percent: number;
  // true when all members tie at the same percent
  all: boolean;
}

// members tied for the lowest displayed percent share
export function lowestHolders(shares: { id: string; share: number }[]): Lowest | null {
  if (!shares.length) return null;
  const percents = shares.map((s) => ({ id: s.id, percent: Math.round(s.share * 100) }));
  const percent = Math.min(...percents.map((p) => p.percent));
  const ids = percents.filter((p) => p.percent === percent).map((p) => p.id);
  return { ids, percent, all: shares.length > 1 && ids.length === shares.length };
}

export interface Alert {
  member: Member;
  // member load ratio
  ratio: number;
  // least-loaded teammate for comparison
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
  // share transferred to assignee (1 for full move)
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

// cap suggestions to a few high-impact moves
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
    // default to relieving the busiest member unless planning for everybody
    const givers = everybody ? ranked : [target];
    for (const candidate of givers.flatMap((giver) => candidateMoves(team, current, giver))) {
      const nextTasks = applySuggestion(current, candidate);
      const next = forecast(team, nextTasks);
      const was = new Map(currentForecast.members.map((m) => [m.member.id, m.load]));
      // reject moves that create a worse overload on someone else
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

// assigns unassigned open tasks to the least-loaded skilled (or learning) member
export function planOwners(team: Team, tasks: Task[]): { ideas: OwnerIdea[]; tasks: Task[] } {
  const ideas: OwnerIdea[] = [];
  if (!team.members.length) return { ideas, tasks };
  let current = tasks;
  // place heaviest tasks first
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
      // allow pairing if member wants to learn the missing skills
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

// returns reasons why no auto-rebalance move applies to an overloaded member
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
