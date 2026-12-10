/**
 * Kalem's answers on the sample board are written from the state of the board by rules. No language model is
 * involved, so they work without a connection and can be checked line by line.
 */
import { contributionReport, evidenceConfidence, proveTask, round1 } from '../../engine/fairproof.ts';
import { alerts, forecast, lowestHolders } from '../../engine/fairguard.ts';
import type { Task, Team } from '../../engine/types.ts';
import { formatList, type Key, type Lang } from '../../i18n/index.ts';
import { personIn, type Person } from '../people.ts';
import { checkRubric, type Criterion } from '../../engine/rubric.ts';
import { planFor, type View } from '../store.ts';

type T = (key: Key, vars?: Record<string, string | number>) => string;

export interface Answer {
  text: string;
  /** Somewhere to go and see it. */
  go?: { view: View; label: string; member?: string };
  /** Pairs of arms to raise: the people the answer is about. */
  about: string[];
}

export const QUESTIONS = [
  { id: 'who', ask: 'kp.q.who' },
  { id: 'move', ask: 'kp.q.move' },
  { id: 'proof', ask: 'kp.q.proof' },
  { id: 'rubric', ask: 'kp.q.rubric' },
  { id: 'score', ask: 'kp.q.score' },
  { id: 'fair', ask: 'kp.q.fair' },
] as const satisfies readonly { id: string; ask: Key }[];

/** How far a task the rubric still misses is. */
function why(t: T, task: Task | undefined): string {
  if (!task) return '';
  if (task.status === 'done') return t('rubric.whyDone');
  if (evidenceConfidence(task) > 0) return t('rubric.whySome');
  return task.status === 'todo' ? t('rubric.whyTodo') : t('rubric.whyDoing');
}

export function answer(id: string, t: T, lang: Lang, team: Team, people: Person[], tasks: Task[], criteria: Criterion[]): Answer {
  const person = (who: string) => personIn(people, who);
  const f = forecast(team, tasks);
  const report = contributionReport(team, tasks);
  const pct = (ratio: number) => Math.round(ratio * 100);
  const title = (task: { title: string }) => task.title.replace(' — ', ', ');
  switch (id) {
    case 'who': {
      const a = alerts(f);
      const go = { view: 'guard' as const, label: t('kp.go.workload') };
      if (a.length === 0) {
        const top = [...f.members].sort((x, y) => y.load - x.load)[0];
        if (!top) return { text: t('kp.a.unknown'), about: [] };
        return { text: t('kp.a.nobody', { name: top.member.first, n: pct(top.load) }), about: [top.member.id], go };
      }
      //several people can hold the least together: name them all
      const least = lowestHolders(f.members.map((m) => ({ id: m.member.id, share: m.load })));
      const calm = f.members.filter((m) => least?.ids.includes(m.member.id)).map((m) => m.member);
      if (calm.length < 2)
        return {
          text: t('kp.a.who', { name: a[0].member.first, n: pct(a[0].ratio), room: a[0].roomWith.first, m: pct(a[0].roomRatio) }),
          about: [a[0].member.id, a[0].roomWith.id],
          go,
        };
      return {
        text: t('kp.a.whoMany', { name: a[0].member.first, n: pct(a[0].ratio), room: formatList(lang, calm.map((m) => m.first)), m: least!.percent }),
        about: [a[0].member.id, ...calm.map((m) => m.id)],
        go,
      };
    }
    case 'move': {
      const plan = planFor(team, tasks);
      if (plan.suggestions.length === 0) return { text: t('kp.a.noMove', { n: f.balance }), about: [], go: { view: 'guard', label: t('kp.go.workload') } };
      const s = plan.suggestions[0];
      const vars = { task: s.taskTitle, from: person(s.from)?.first ?? '', to: person(s.to)?.first ?? '', a: s.balanceBefore, b: s.balanceAfter };
      return { text: t(s.kind === 'move' ? 'kp.a.move' : 'kp.a.share', vars), about: [s.from, s.to], go: { view: 'guard', label: t('kp.go.decide') } };
    }
    case 'proof': {
      const empty = tasks.filter((x) => x.status === 'done' && proveTask(x).pending);
      const go = { view: 'proof' as const, label: t('kp.go.proof') };
      if (empty.length === 0) return { text: t('kp.a.allProven'), about: [], go };
      const who = [...new Set(empty.map((x) => x.assignees[0]?.member).filter((m): m is string => m !== undefined))];
      return { text: t('kp.a.unproven', { tasks: formatList(lang, empty.map(title)), n: round1(empty.reduce((s, x) => s + x.points, 0)) }), about: who, go };
    }
    case 'rubric': {
      const checks = checkRubric(criteria, tasks).filter((c) => !c.criterion.live);
      const worst = [...checks].sort((a, b) => a.cover - b.cover)[0];
      const go = { view: 'rubric' as const, label: t('kp.go.rubric') };
      if (!worst) return { text: t('kp.a.noRubric'), about: [], go };
      const first = worst.missing[0];
      const lead = t('kp.a.rubric', { name: worst.criterion.name, n: pct(worst.cover) });
      return { text: first ? `${lead} ${t('kp.a.rubricFirst', { task: title(first), why: why(t, tasks.find((x) => x.id === first.id)) })}` : lead, about: [], go };
    }
    case 'score':
      return { text: t('kp.a.score'), about: [], go: { view: 'proof', label: t('kp.go.one') } };
    case 'fair': {
      const top = [...report.members].sort((a, b) => b.share - a.share);
      if (top.length < 2) return { text: t('kp.a.unknown'), about: [] };
      const low = top[top.length - 1];
      return {
        text: t('kp.a.fair', { top: top[0].member.first, a: pct(top[0].share), low: low.member.first, b: pct(low.share), eq: Math.round(100 / top.length) }),
        about: [top[0].member.id, low.member.id],
        go: { view: 'report', label: t('kp.go.page', { name: low.member.first }), member: low.member.id },
      };
    }
    default:
      return { text: t('kp.a.unknown'), about: [] };
  }
}

/** Matches a typed question, in English or Arabic, with the one it is closest to. */
export function understand(text: string): string {
  const q = text.toLowerCase();
  if (/(overload|busy|busiest|too much|drown|burn|tired|stress|ضغط|مضغوط|مشغول|حمل|حِمل|زيادة|كتير|تعبان)/.test(q)) return 'who';
  if (/(move|rebalanc|help|solution|fix|what should|suggest|انقل|نقل|حل|نعمل ايه|نعمل إيه|اقترح|ساعد)/.test(q)) return 'move';
  if (/(rubric|criteria|criterion|marks|teacher|instructor|requirement|معايير|معيار|تقييم|درجات|الدكتور|المعيد|المطلوب)/.test(q)) return 'rubric';
  if (/(score|calculat|formula|points|how.*(work|made|number)|نقط|نقاط|بيتحسب|يتحسب|حساب|معادلة)/.test(q)) return 'score';
  if (/(proof|evidence|prove|empty|missing|اثبات|إثبات|دليل|ناقص|فاضي)/.test(q)) return 'proof';
  if (/(fair|share|equal|balance|who did|contribut|عدل|بالعدل|متساوي|توازن|مين عمل|مساهمة)/.test(q)) return 'fair';
  return 'unknown';
}
