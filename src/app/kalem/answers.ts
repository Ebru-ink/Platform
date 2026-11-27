/**
 * Kalem's answers are written from the state of the board by rules. No language model is involved,
 * so they work without a connection and can be checked line by line.
 */
import { contributionReport, proveTask, round1 } from '../../engine/fairproof.ts';
import { alerts, forecast } from '../../engine/fairguard.ts';
import type { Task, Team } from '../../engine/types.ts';
import { personIn, type Person } from '../people.ts';
import { checkRubric, type Criterion } from '../../engine/rubric.ts';
import { planFor, type View } from '../store.ts';

export interface Answer {
  text: string;
  /** Somewhere to go and see it. */
  go?: { view: View; label: string; member?: string };
  /** Pairs of arms to raise: the people the answer is about. */
  about: string[];
}

export const QUESTIONS = [
  { id: 'who', ask: 'Who is overloaded?' },
  { id: 'move', ask: 'What should we do about it?' },
  { id: 'proof', ask: 'What has no proof yet?' },
  { id: 'rubric', ask: 'What does the rubric still miss?' },
  { id: 'score', ask: 'How is a score made?' },
  { id: 'fair', ask: 'Are we sharing the work?' },
] as const;

const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

export function answer(id: string, team: Team, people: Person[], tasks: Task[], criteria: Criterion[]): Answer {
  const person = (who: string) => personIn(people, who);
  const f = forecast(team, tasks);
  const report = contributionReport(team, tasks);
  switch (id) {
    case 'who': {
      const a = alerts(f);
      if (a.length === 0) {
        const top = [...f.members].sort((x, y) => y.peak.ratio - x.peak.ratio)[0];
        return { text: `Nobody. ${top.member.first} is the busiest, at ${Math.round(top.peak.ratio * 100)}% of what one person can carry.`, about: [top.member.id], go: { view: 'guard', label: 'See the jars' } };
      }
      return {
        text: `${a[0].member.first}. The work due by ${a[0].weekday} is ${Math.round(a[0].ratio * 100)}% of what fits. ${a[0].roomWith.first} has the most room, at ${Math.round(a[0].roomRatio * 100)}%.`,
        about: [a[0].member.id, a[0].roomWith.id],
        go: { view: 'guard', label: 'See the jars' },
      };
    }
    case 'move': {
      const plan = planFor(team, tasks);
      if (plan.suggestions.length === 0) return { text: `Nothing. Balance is ${f.balance} of 100, and no single move would make it noticeably better.`, about: [], go: { view: 'guard', label: 'See the jars' } };
      const s = plan.suggestions[0];
      return {
        text: `${s.kind === 'move' ? `Move ${s.taskTitle} from ${person(s.from)!.first} to ${person(s.to)!.first}` : `Let ${person(s.to)!.first} share ${s.taskTitle}`}. Balance goes from ${s.balanceBefore} to ${s.balanceAfter}. I only propose. You decide.`,
        about: [s.from, s.to],
        go: { view: 'guard', label: 'Decide' },
      };
    }
    case 'proof': {
      const empty = tasks.filter((t) => t.status === 'done' && proveTask(t).pending);
      if (empty.length === 0) return { text: 'Nothing. Every finished task has enough proof behind it.', about: [], go: { view: 'proof', label: 'See the bars' } };
      const who = [...new Set(empty.map((t) => t.assignees[0]?.member))];
      return {
        text: `${list(empty.map((t) => t.title.replace(' — ', ', ')))}. ${empty.length === 1 ? 'It is' : 'They are'} finished, but ${round1(empty.reduce((s, t) => s + t.points, 0))} points stay empty until something shows it.`,
        about: who,
        go: { view: 'proof', label: 'See the bars' },
      };
    }
    case 'rubric': {
      const checks = checkRubric(criteria, tasks).filter((c) => !c.criterion.live);
      const worst = [...checks].sort((a, b) => a.cover - b.cover)[0];
      if (!worst) return { text: 'There is nothing to check in this rubric beforehand.', about: [], go: { view: 'rubric', label: 'Open the rubric' } };
      return {
        text: `Most of all ${worst.criterion.name.toLowerCase()}: ${Math.round(worst.cover * 100)}% has evidence.${worst.missing[0] ? ` First on the list is ${worst.missing[0].title.replace(' — ', ', ')}, ${worst.missing[0].why}.` : ''}`,
        about: [],
        go: { view: 'rubric', label: 'Open the rubric' },
      };
    }
    case 'score':
      return { text: 'Difficulty, times evidence, times delivery. Three numbers you can open, with reasons you can challenge. I never score a person, only a piece of work.', about: [], go: { view: 'proof', label: 'Open one' } };
    case 'fair': {
      const top = [...report.members].sort((a, b) => b.share - a.share);
      return {
        text: `${top[0].member.first} has proven ${Math.round(top[0].share * 100)}%, ${top[top.length - 1].member.first} ${Math.round(top[top.length - 1].share * 100)}%. Equal would be 20. It is worth talking about, and it is not a verdict.`,
        about: [top[0].member.id, top[top.length - 1].member.id],
        go: { view: 'report', label: `Open ${top[top.length - 1].member.first}’s page`, member: top[top.length - 1].member.id },
      };
    }
    default:
      return { text: 'I can talk about load, proof, the rubric and the balance of this team. Ask me about one of those.', about: [] };
  }
}

/** Matches a typed question with the one it is closest to. */
export function understand(text: string): string {
  const t = text.toLowerCase();
  if (/(overload|busy|busiest|too much|drown|burn|tired|stress)/.test(t)) return 'who';
  if (/(move|rebalanc|help|solution|fix|what should|suggest)/.test(t)) return 'move';
  if (/(rubric|criteria|criterion|marks|teacher|instructor|requirement)/.test(t)) return 'rubric';
  if (/(score|calculat|formula|points|how.*(work|made|number))/.test(t)) return 'score';
  if (/(proof|evidence|prove|empty|missing)/.test(t)) return 'proof';
  if (/(fair|share|equal|balance|who did|contribut)/.test(t)) return 'fair';
  return 'unknown';
}
