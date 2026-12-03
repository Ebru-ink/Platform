/**
 * Skills: what each person leads, can do and wants to learn, and what the work needs. The team's skills are the words
 * its people and its tasks use (Backend domain.TeamSkills), so there is no separate list to keep in step: a skill
 * nobody has, learns or needs is not one the team plans with.
 */
import { canDo, remainingEffort, skillsToLearn } from './fairguard.ts';
import type { Member, Skill, Task, Team } from './types.ts';

/** Skills in one list (what someone can do, or is learning, or what a task needs), as the backend allows. */
export const MAX_SKILLS = 8;
/** Characters in one skill, as the backend allows. */
export const MAX_SKILL = 32;

/** How well someone knows a skill, from most to least. */
export type Level = 'lead' | 'can' | 'learning';

export const LEVELS: readonly Level[] = ['lead', 'can', 'learning'];

export function levelOf(m: Member, skill: Skill): Level | null {
  if (m.leads?.includes(skill)) return 'lead';
  if (m.skills.includes(skill)) return 'can';
  if (m.learning?.includes(skill)) return 'learning';
  return null;
}

/** A member's skills as the three lists the server keeps, from one level per skill. */
export function listsOf(levels: Record<Skill, Level | null>): { skills: Skill[]; leads: Skill[]; learning: Skill[] } {
  const all = Object.entries(levels);
  return {
    skills: all.filter(([, l]) => l === 'lead' || l === 'can').map(([s]) => s),
    leads: all.filter(([, l]) => l === 'lead').map(([s]) => s),
    learning: all.filter(([, l]) => l === 'learning').map(([s]) => s),
  };
}

/** A skill as the server keeps it: trimmed, spaces collapsed, lower case (Backend domain.Skills). */
export function cleanSkill(s: string): Skill {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The team's skills, the most used first, then alphabetically, exactly as the backend lists them for Kalem. */
export function teamSkills(members: Member[], tasks: Task[]): Skill[] {
  const uses = new Map<Skill, number>();
  const add = (list: Skill[] | undefined) => list?.forEach((s) => uses.set(s, (uses.get(s) ?? 0) + 1));
  for (const m of members) {
    add(m.skills);
    add(m.learning);
  }
  for (const t of tasks) add(t.skills);
  return [...uses.keys()].sort((a, b) => (uses.get(b)! - uses.get(a)! !== 0 ? uses.get(b)! - uses.get(a)! : a < b ? -1 : a > b ? 1 : 0));
}

/** Whether open work needs a skill that nobody, or only one person, can do. */
export type Cover = 'gap' | 'one' | 'fine';

export interface SkillCover {
  skill: Skill;
  leads: string[];
  /** Everybody who can do it, the ones who lead it included. */
  can: string[];
  learning: string[];
  /** Open tasks that need it. */
  tasks: string[];
  /** Effort points those tasks still need. */
  points: number;
  cover: Cover;
}

const isOpen = (t: Task) => t.status !== 'done' && t.status !== 'backlog';

/** Who covers each of the team's skills, and where open work would wait on one person or on nobody. */
export function coverage(team: Team, tasks: Task[]): SkillCover[] {
  return teamSkills(team.members, tasks).map((skill) => {
    const needing = tasks.filter((t) => isOpen(t) && t.skills.includes(skill));
    const can = team.members.filter((m) => m.skills.includes(skill)).map((m) => m.id);
    return {
      skill,
      leads: team.members.filter((m) => m.leads?.includes(skill)).map((m) => m.id),
      can,
      learning: team.members.filter((m) => m.learning?.includes(skill)).map((m) => m.id),
      tasks: needing.map((t) => t.id),
      points: needing.reduce((sum, t) => sum + remainingEffort(t), 0),
      cover: needing.length === 0 || can.length >= 2 ? 'fine' : can.length === 1 ? 'one' : 'gap',
    };
  });
}

/** The people who have not said what they can do yet. */
export function withoutSkills(team: Team): Member[] {
  return team.members.filter((m) => m.skills.length === 0 && (m.learning?.length ?? 0) === 0);
}

/** Who on the team can take the task alone, and who could share it to learn what it needs. */
export function fitFor(team: Team, task: Task): { can: Member[]; learning: Member[] } {
  return {
    can: task.skills.length ? team.members.filter((m) => canDo(m, task)) : [],
    learning: team.members.filter((m) => skillsToLearn(m, task).length > 0),
  };
}

/** Common skills of student projects, in the project's language, for a team that has not named its own yet. */
export const STARTERS: Record<'en' | 'ar', Skill[]> = {
  en: ['research', 'writing', 'slides', 'design', 'data analysis', 'coding', 'presenting', 'video editing', 'proofreading', 'surveys'],
  ar: ['بحث', 'كتابة', 'عروض تقديمية', 'تصميم', 'تحليل بيانات', 'برمجة', 'تقديم', 'مونتاج فيديو', 'تدقيق لغوي', 'استبيانات'],
};
