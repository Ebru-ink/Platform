// central zustand store for demo and live workspaces (live actions delegate to boardbackend)
import { useCallback } from 'react';
import { create } from 'zustand';
import { tasks as seed, team as atlas } from '../data/atlas.ts';
import { proveTask } from '../engine/fairproof.ts';
import { applySuggestion, forecast, planOwners, planRebalance, type Suggestion } from '../engine/fairguard.ts';
import { SAMPLE_RUBRIC, type Criterion } from '../engine/rubric.ts';
import type { Evidence, EvidenceKind, Task, Team } from '../engine/types.ts';
import { applyLang, formatList, translate, type Key, type Lang } from '../i18n/index.ts';
import { ApiError } from '../live/errors.ts';
import { demoPeople, personIn, type Person } from './people.ts';

export type View = 'home' | 'board' | 'proof' | 'rubric' | 'guard' | 'report';
export const VIEWS: View[] = ['home', 'board', 'proof', 'rubric', 'guard', 'report'];

export interface Note {
  id: number;
  text: string;
  tone: 'plain' | 'good' | 'warn';
  undo?: () => void;
}

// metadata for a live backend-backed project
export interface LiveInfo {
  project: string;
  name: string;
  course: string;
  // current user's member id
  me: string;
  userId: string;
  owner: boolean;
  kalemOn: boolean;
  archived: boolean;
  language: Lang;
  starts: string;
  deadline: string;
  description: string;
  timezone: string;
}

// member skill buckets (skills includes leads)
export interface SkillLists {
  skills: string[];
  leads: string[];
  learning: string[];
}

export interface TaskEdit {
  title?: string;
  notes?: string;
  due?: string;
}

// backend adapter interface for live project mutations
export interface BoardBackend {
  start(id: string): Promise<void>;
  putBack(id: string): Promise<void>;
  claim(id: string): Promise<void>;
  progress(id: string, value: number): void;
  deliver(id: string): Promise<boolean>;
  reopen(id: string): Promise<void>;
  give(id: string, member: string | null): Promise<void>;
  // auto-assigns unassigned tasks and returns count assigned
  findOwners(): Promise<number>;
  editTask(id: string, edit: TaskEdit): Promise<void>;
  setTaskSkills(id: string, skills: string[]): Promise<void>;
  setMySkills(lists: SkillLists): Promise<void>;
  removeTask(id: string): Promise<void>;
  addFile(id: string, file: File, onProgress?: (percent: number) => void): Promise<void>;
  addLink(id: string, url: string): Promise<void>;
  removeEvidence(id: string, evidenceId: string): Promise<void>;
  review(id: string, accept: boolean, note?: string): Promise<void>;
  setPoints(id: string, points: number): void;
  addTask(title: string, member: string | null, points: number, due?: string, notes?: string): Promise<string>;
  approve(s: Suggestion): Promise<void>;
  undoLast(): void;
  setRubric(name: string, criteria: Criterion[], sample?: boolean): Promise<void>;
  addDecision(text: string): Promise<void>;
  explain(e: unknown): string;
  // resolves download/preview url for an evidence file id
  fileUrl(id: string): string;
}

interface State {
  view: View;
  team: Team;
  people: Person[];
  tasks: Task[];
  // active task sheet id
  open: string | null;
  // section to focus when opening the task sheet
  openPart: 'hand' | 'check' | null;
  kalem: boolean;
  // requested initial tab when opening kalem
  kalemTab: 'ask' | 'today' | 'meeting' | 'log' | null;
  // queued contextual prompt for kalem to send once
  kalemAsk: { text: string; at: number } | null;
  // opens board with new-task composer active
  composing: boolean;
  // selected member id for proof/report views
  member: string;
  rubric: { name: string; criteria: Criterion[]; sample: boolean };
  // applied rebalance suggestions with prior task snapshots for undo
  approved: { suggestion: Suggestion; before: Task[] }[];
  note: Note | null;
  // true while guided tour is running
  touring: boolean;
  // recently proven task id for animation highlight
  fresh: { id: string; at: number } | null;
  lang: Lang;
  live: LiveInfo | null;
  backend: BoardBackend | null;
  // task ids with in-flight saves
  saving: Record<string, true>;
}

interface Actions {
  go: (view: View) => void;
  openTask: (id: string | null) => void;
  setKalem: (on: boolean) => void;
  askKalem: (question: string) => void;
  setMember: (id: string) => void;
  setSaving: (id: string, on: boolean) => void;
  start: (id: string) => Promise<void>;
  putBack: (id: string) => Promise<void>;
  claim: (id: string) => Promise<void>;
  progress: (id: string, value: number) => void;
  deliver: (id: string) => Promise<boolean>;
  reopen: (id: string) => Promise<void>;
  give: (id: string, member: string | null) => Promise<void>;
  findOwners: () => Promise<number>;
  editTask: (id: string, edit: TaskEdit) => Promise<void>;
  setTaskSkills: (id: string, skills: string[]) => Promise<void>;
  setMySkills: (lists: SkillLists) => Promise<void>;
  removeTask: (id: string) => Promise<void>;
  addEvidence:(id: string, e: Omit<Evidence, 'id' | 'author' | 'at'> & { author?: string }) => void;
  addFile: (id: string, file: File, onProgress?: (percent: number) => void) => Promise<void>;
  addLink: (id: string, url: string) => Promise<void>;
  removeEvidence: (id: string, evidenceId: string) => Promise<void>;
  review: (id: string, by: string | null) => void;
  accept: (id: string, on: boolean) => void;
  check: (id: string, accept: boolean, note?: string) => Promise<void>;
  setPoints: (id: string, points: number) => void;
  addTask: (title: string, member: string | null, points: number, due?: string, notes?: string) => Promise<string>;
  approve: (s: Suggestion) => Promise<void>;
  undoLast: () => void;
  setRubric: (name: string, criteria: Criterion[], sample?: boolean) => Promise<void>;
  addDecision: (text: string) => Promise<void>;
  say: (text: string, tone?: Note['tone'], undo?: () => void) => void;
  clearNote: () => void;
  setTouring: (on: boolean) => void;
  reset: () => void;
  setLang: (lang: Lang) => void;
  openLive: (live: LiveInfo, team: Team, people: Person[], tasks: Task[], rubric: State['rubric'], backend: BoardBackend) => void;
  syncLive: (patch: Partial<Pick<State, 'team' | 'people' | 'tasks' | 'rubric' | 'live'>>) => void;
  openDemo: () => void;
}

const demo = (): Omit<State, 'lang'> => ({
  view: 'home',
  team: atlas,
  people: demoPeople,
  tasks: seed,
  open: null,
  openPart: null,
  kalem: false,
  kalemTab: null,
  kalemAsk: null,
  composing: false,
  member: 'omar',
  rubric: SAMPLE_RUBRIC,
  approved: [],
  note: null,
  touring: false,
  fresh: null,
  live: null,
  backend: null,
  saving: {},
});

let serial = 100;
let notes = 0;
const FIB = [1, 2, 3, 5, 8, 13];
export const nextPoints = (p: number, up: boolean) => {
  const i = FIB.findIndex((f) => f >= p);
  return FIB[Math.max(0, Math.min(FIB.length - 1, i + (up ? 1 : -1)))];
};

const patch = (tasks: Task[], id: string, f: (t: Task) => Task) => tasks.map((t) => (t.id === id ? f(t) : t));

// returns tasks with one task reassigned
export const handOver = (tasks: Task[], id: string, member: string) => patch(tasks, id, (t) => ({ ...t, assignees: [{ member, share: 1 }] }));

// default to english for demo board; live app sets user language on boot
export const useApp = create<State & Actions>((set, get) => ({
  ...demo(),
  lang: 'en',
  go: (view) => set({ view, open: null }),
  openTask: (open) => set({ open, openPart: null }),
  setKalem: (kalem) => set({ kalem }),
  askKalem: (text) => set({ kalem: true, kalemTab: 'ask', kalemAsk: { text, at: Date.now() } }),
  setMember: (member) => set({ member }),
  setSaving: (id, on) => {
    const saving = { ...get().saving };
    if (on) saving[id] = true;
    else delete saving[id];
    set({ saving });
  },
  start: async (id) => {
    const b = get().backend;
    if (b) return b.start(id);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, status: 'doing', progress: t.progress ?? 0.1 })) });
  },
  putBack: async (id) => {
    const b = get().backend;
    if (b) return b.putBack(id);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, status: 'todo', progress: undefined })) });
  },
  claim: async (id) => {
    const b = get().backend;
    if (b) return b.claim(id);
    // demo mode claims as the currently selected member
    const { member, team, lang } = get();
    set({ tasks: handOver(get().tasks, id, member) });
    get().say(translate(lang, 'demo.taken', { name: team.members.find((m) => m.id === member)?.first ?? '' }), 'good');
  },
  progress: (id, value) => {
    const b = get().backend;
    if (b) return b.progress(id, value);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, progress: Math.max(0, Math.min(1, value)), status: value >= 0.95 ? 'review' : 'doing' })) });
  },
  deliver: async (id) => {
    const { tasks, say, backend, team } = get();
    if (backend) return backend.deliver(id);
    const task = tasks.find((t) => t.id === id)!;
    if (task.evidence.length === 0) {
      say(translate(get().lang, 'hand.needProof'), 'warn');
      return false;
    }
    set({
      tasks: patch(tasks, id, (t) => ({ ...t, status: 'done', progress: 1, completedAt: team.today, locked: false })),
      fresh: { id, at: Date.now() },
    });
    const after = proveTask(get().tasks.find((t) => t.id === id)!);
    say(translate(get().lang, 'demo.proven', { n: after.verified.toFixed(1) }), 'good');
    return true;
  },
  reopen: async (id) => {
    const b = get().backend;
    if (b) return b.reopen(id);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, status: 'doing', completedAt: undefined, execution: {} })) });
  },
  give: async (id, member) => {
    const b = get().backend;
    if (b) return b.give(id, member);
    const { team } = get();
    const before = get().tasks;
    if (!member) {
      set({ tasks: patch(before, id, (t) => ({ ...t, assignees: [] })) });
      return;
    }
    const after = handOver(before, id, member);
    const who = team.members.find((m) => m.id === member)!;
    const balance = (tasks: Task[]) => forecast(team, tasks).balance;
    set({ tasks: after });
    get().say(translate(get().lang, 'own.given', { name: who.first, a: balance(before), b: balance(after) }), 'plain', () => set({ tasks: before }));
  },
  editTask: async (id, edit) => {
    const b = get().backend;
    if (b) return b.editTask(id, edit);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, title: edit.title ?? t.title, description: edit.notes ?? t.description, due: edit.due ?? t.due })) });
  },
  setTaskSkills: async (id, skills) => {
    const b = get().backend;
    if (b) return b.setTaskSkills(id, skills);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, skills })) });
  },
  setMySkills: async (lists) => {
    const b = get().backend;
    if (b) return b.setMySkills(lists);
    const { team, member } = get();
    set({ team: { ...team, members: team.members.map((m) => (m.id === member ? { ...m, ...lists } : m)) } });
  },
  removeTask: async (id) => {
    const b = get().backend;
    if (b) return b.removeTask(id);
    set({ tasks: get().tasks.filter((t) => t.id !== id), open: get().open === id ? null : get().open });
  },
  findOwners: async () => {
    const b = get().backend;
    if (b) return b.findOwners();
    const { team, lang } = get();
    const before = get().tasks;
    const { ideas, tasks } = planOwners(team, before);
    if (!ideas.length) return 0;
    const name = (id: string) => team.members.find((m) => m.id === id)!.first;
    const who = ideas.map((i) => translate(lang, 'home.foundTo', { task: i.taskTitle, name: name(i.member) }));
    set({ tasks });
    const list = formatList(lang, who.slice(0, 2));
    get().say(who.length > 2 ? translate(lang, 'home.foundMore', { list, n: who.length - 2 }) : translate(lang, 'home.found', { list }), 'good', () => set({ tasks: before }));
    return ideas.length;
  },
  addEvidence: (id, e) => {
    const { team } = get();
    const task = get().tasks.find((t) => t.id === id)!;
    const before = task.status === 'done' ? proveTask(task) : null;
    serial += 1;
    const evidence: Evidence = { ...e, id: `new-${serial}`, author: e.author ?? task.assignees[0]?.member ?? 'team', at: team.today };
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, evidence: [...t.evidence, evidence] })) });
    const after = get().tasks.find((t) => t.id === id)!;
    if (before?.pending && !proveTask(after).pending) {
      set({ fresh: { id, at: Date.now() } });
      get().say(translate(get().lang, 'demo.provenNow'), 'good');
    }
  },
  addFile: async (id, file, onProgress) => {
    const b = get().backend;
    if (b) return b.addFile(id, file, onProgress);
    const task = get().tasks.find((t) => t.id === id)!;
    const c = classify(file.name, task, get().lang);
    get().addEvidence(id, { kind: c.kind, title: c.title, source: c.source, relevance: c.relevance });
    get().say(c.why);
  },
  addLink: async (id, url) => {
    const b = get().backend;
    if (b) return b.addLink(id, url);
    const task = get().tasks.find((t) => t.id === id)!;
    const c = classify(url, task, get().lang);
    get().addEvidence(id, { kind: c.kind, title: c.title, source: c.source, relevance: c.relevance });
    get().say(c.why);
  },
  removeEvidence: async (id, evidenceId) => {
    const b = get().backend;
    if (b) return b.removeEvidence(id, evidenceId);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, evidence: t.evidence.filter((e) => e.id !== evidenceId) })) });
  },
  review: (id, by) => set({ tasks: patch(get().tasks, id, (t) => ({ ...t, execution: { ...t.execution, reviewedBy: by ?? undefined } })) }),
  accept: (id, on) => {
    const b = get().backend;
    if (b) return void b.review(id, on).catch((e) => get().say(b.explain(e), 'warn'));
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, execution: { ...t.execution, accepted: on } })) });
  },
  check: async (id, accept, note) => {
    const b = get().backend;
    if (b) return b.review(id, accept, note);
    set({
      tasks: patch(get().tasks, id, (t) =>
        accept ? { ...t, execution: { ...t.execution, accepted: true, reviewedBy: 'team' } } : { ...t, status: 'doing', completedAt: undefined, reviewNote: note, execution: {} },
      ),
    });
  },
  setPoints: (id, points) => {
    const b = get().backend;
    if (b) return b.setPoints(id, points);
    const old = get().tasks.find((t) => t.id === id)!.points;
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, points })) });
    get().say(translate(get().lang, 'demo.resized', { a: old, b: points }));
  },
  addTask: async (title, member, points, due, notes) => {
    const b = get().backend;
    if (b) return b.addTask(title, member, points, due, notes);
    serial += 1;
    const id = `ATL-${serial}`;
    const task: Task = {
      id, title, epic: 'Team', skills: [], status: 'todo', points: points || 3,
      assignees: member ? [{ member, share: 1 }] : [],
      due: due ?? get().team.deadline, evidence: [], execution: {}, description: notes || undefined,
    };
    set({ tasks: [task, ...get().tasks] });
    return id;
  },
  approve: async (suggestion) => {
    const b = get().backend;
    if (b) return b.approve(suggestion);
    const before = get().tasks;
    set({ tasks: applySuggestion(before, suggestion), approved: [...get().approved, { suggestion, before }] });
  },
  undoLast: () => {
    const b = get().backend;
    if (b) return b.undoLast();
    const { approved } = get();
    const last = approved[approved.length - 1];
    if (last) set({ tasks: last.before, approved: approved.slice(0, -1) });
  },
  setRubric: async (name, criteria, sample = false) => {
    const b = get().backend;
    if (b) return b.setRubric(name, criteria, sample);
    set({ rubric: { name, criteria, sample } });
  },
  addDecision: async (text) => {
    const b = get().backend;
    if (b) return b.addDecision(text);
  },
  say: (text, tone = 'plain', undo) => {
    notes += 1;
    const id = notes;
    set({ note: { id, text, tone, undo } });
    window.setTimeout(() => {
      if (get().note?.id === id) set({ note: null });
    }, 4600);
  },
  clearNote: () => set({ note: null }),
  setTouring: (touring) => set({ touring }),
  reset: () => {
    if (get().live) return;
    set({ ...demo(), view: get().view });
  },
  setLang: (lang) => {
    applyLang(lang);
    set({ lang });
  },
  openLive: (live, team, people, tasks, rubric, backend) =>
    set({ ...demo(), view: get().view === 'home' ? 'home' : get().view, live, team, people, tasks, rubric, backend, member: people[0]?.id ?? '' }),
  syncLive: (p) => {
    const next: Partial<State> = { ...p };
    // reset selected member if removed
    if (p.people && !p.people.some((x) => x.id === get().member)) next.member = p.people[0]?.id ?? '';
    // close sheet if open task was deleted
    if (p.tasks && get().open && !p.tasks.some((t) => t.id === get().open)) next.open = null;
    set(next);
  },
  openDemo: () => set({ ...demo(), view: get().view }),
}));

export const useTeam = () => useApp((s) => s.team);

export const usePeople = () => useApp((s) => s.people);

export function usePerson(): (id: string | undefined) => Person | undefined {
  const people = usePeople();
  return useCallback((id: string | undefined) => personIn(people, id), [people]);
}

export function useT(): (key: Key, vars?: Record<string, string | number>) => string {
  const lang = useApp((s) => s.lang);
  return useCallback((key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
}

export const planFor = (team: Team, tasks: Task[]) => planRebalance(team, tasks);

// heuristic evidence classification from filename or url (used in demo mode)
export function classify(name: string, task: Task, lang: Lang = 'en'): { kind: EvidenceKind; title: string; source: string; relevance: number; why: string } {
  const low = name.toLowerCase();
  let kind: EvidenceKind = 'file';
  let source = 'Upload';
  if (/^https?:\/\//.test(low)) {
    kind = /github\.com\/.+\/pull\//.test(low) ? 'pull' : /github\.com|gitlab\.com/.test(low) ? 'commit' : /figma\.com/.test(low) ? 'design' : /docs\.google|notion\.|overleaf/.test(low) ? 'doc' : 'link';
    source = /github/.test(low) ? 'GitHub' : /figma/.test(low) ? 'Figma' : /google/.test(low) ? 'Drive' : /notion/.test(low) ? 'Notion' : 'Link';
  } else if (/\.(png|jpe?g|webp|gif|heic)$/.test(low)) kind = 'screenshot';
  else if (/\.(pdf|docx?|md|txt|pptx?|odt)$/.test(low)) kind = 'doc';
  else if (/\.(fig|sketch|xd|psd|ai|svg)$/.test(low)) kind = 'design';
  else if (/(test|spec|report).*\.(html|xml|json|csv)$/.test(low)) kind = 'test';
  const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  const wanted = words(`${task.title} ${task.epic} ${task.skills.join(' ')}`);
  const hits = [...words(name)].filter((w) => wanted.has(w) || [...wanted].some((x) => x.length > 4 && (x.startsWith(w) || w.startsWith(x))));
  const relevance = Math.min(0.95, 0.62 + hits.length * 0.12);
  const short = name.replace(/^https?:\/\/(www\.)?/, '').slice(0, 64);
  const label = translate(lang, `kind.${kind}` as Key);
  return {
    kind, source, relevance, title: short,
    why: hits.length ? translate(lang, 'proofWhy.mentions', { kind: label, words: formatList(lang, hits.slice(0, 2)) }) : translate(lang, 'proofWhy.none', { kind: label }),
  };
}

// formats errors via live backend or translated apierror
export function explain(e: unknown): string {
  const { backend, lang } = useApp.getState();
  if (backend) return backend.explain(e);
  const err = ApiError.from(e);
  return err.key ? translate(lang, err.key as Key) : err.message;
}
