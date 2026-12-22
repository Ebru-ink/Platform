// team skill tracking and coverage helpers (mirrors backend domain.teamskills)
import { canDo, remainingEffort, skillsToLearn } from './fairguard.ts';
import type { Member, Skill, Task, Team } from './types.ts';

// max skills per list (matches backend limit)
export const MAX_SKILLS = 8;
// max skill name length (matches backend limit)
export const MAX_SKILL = 32;

// proficiency levels from highest to lowest
export type Level = 'lead' | 'can' | 'learning';

export const LEVELS: readonly Level[] = ['lead', 'can', 'learning'];

export function levelOf(m: Member, skill: Skill): Level | null {
  if (m.leads?.includes(skill)) return 'lead';
  if (m.skills.includes(skill)) return 'can';
  if (m.learning?.includes(skill)) return 'learning';
  return null;
}

// splits a level map into server skill lists
export function listsOf(levels: Record<Skill, Level | null>): { skills: Skill[]; leads: Skill[]; learning: Skill[] } {
  const all = Object.entries(levels);
  return {
    skills: all.filter(([, l]) => l === 'lead' || l === 'can').map(([s]) => s),
    leads: all.filter(([, l]) => l === 'lead').map(([s]) => s),
    learning: all.filter(([, l]) => l === 'learning').map(([s]) => s),
  };
}

// normalizes a skill name to match backend domain.skills
export function cleanSkill(s: string): Skill {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

// returns team skills sorted by frequency then alphabetically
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

// skill coverage status for open work
export type Cover = 'gap' | 'one' | 'fine';

export interface SkillCover {
  skill: Skill;
  leads: string[];
  // all members who can do it (including leads)
  can: string[];
  learning: string[];
  // open task ids requiring this skill
  tasks: string[];
  // remaining effort points for those tasks
  points: number;
  cover: Cover;
}

const isOpen = (t: Task) => t.status !== 'done' && t.status !== 'backlog';

// computes per-skill coverage across members and open tasks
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

// members with no skills or learning goals set
export function withoutSkills(team: Team): Member[] {
  return team.members.filter((m) => m.skills.length === 0 && (m.learning?.length ?? 0) === 0);
}

// finds members who can take or pair-learn a task
export function fitFor(team: Team, task: Task): { can: Member[]; learning: Member[] } {
  return {
    can: task.skills.length ? team.members.filter((m) => canDo(m, task)) : [],
    learning: team.members.filter((m) => skillsToLearn(m, task).length > 0),
  };
}

// default starter skills by language
export const STARTERS: Record<'en' | 'ar', Skill[]> = {
  en: ['research', 'writing', 'slides', 'design', 'data analysis', 'coding', 'presenting', 'video editing', 'proofreading', 'surveys'],
  ar: ['بحث', 'كتابة', 'عروض تقديمية', 'تصميم', 'تحليل بيانات', 'برمجة', 'تقديم', 'مونتاج فيديو', 'تدقيق لغوي', 'استبيانات'],
};
