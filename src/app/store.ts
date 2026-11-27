/**
 * Everything the board knows. All numbers on screen come from the engines and this state, so a change made anywhere
 * (a drop pulled into the picture, a proof removed, a move approved) is visible everywhere at once.
 *
 * Two kinds of workspace use the same screens: the sample team (everything runs in this browser) and a real project.
 * A real project attaches a BoardBackend: every action then goes through it (the change shows at once, the server
 * confirms it, and a refusal puts the board back as it was).
 */
import { useCallback } from 'react';
import { create } from 'zustand';
import { tasks as seed, team as atlas } from '../data/atlas.ts';
import { EVIDENCE_LABEL, evidenceConfidence, PENDING_THRESHOLD, proveTask } from '../engine/fairproof.ts';
import { applySuggestion, forecast, planOwners, planRebalance, type Suggestion } from '../engine/fairguard.ts';
import { SAMPLE_RUBRIC, type Criterion } from '../engine/rubric.ts';
import type { Evidence, EvidenceKind, Task, Team } from '../engine/types.ts';
import { applyLang, translate, type Key, type Lang } from '../i18n/index.ts';
import { demoPeople, personIn, type Person } from './people.ts';

export type View = 'home' | 'board' | 'proof' | 'rubric' | 'guard' | 'report';
export const VIEWS: View[] = ['home', 'board', 'proof', 'rubric', 'guard', 'report'];

export interface Note {
  id: number;
  text: string;
  tone: 'plain' | 'good' | 'warn';
  undo?: () => void;
}

/** What a real project adds to the board: who is looking, and what only the server knows. */
export interface LiveInfo {
  project: string;
  name: string;
  course: string;
  /** The signed-in person's member ID in this project. */
  me: string;
  userId: string;
  owner: boolean;
  kalemOn: boolean;
  archived: boolean;
  language: Lang;
}

/** The actions of a real project. Each shows its change at once, and puts it back if the server says no. */
export interface BoardBackend {
  start(id: string): void;
  putBack(id: string): void;
  progress(id: string, value: number): void;
  deliver(id: string): boolean;
  give(id: string, member: string): void;
  findOwners(): void;
  addFile(id: string, file: File): void;
  addLink(id: string, url: string): void;
  removeEvidence(id: string, evidenceId: string): void;
  review(id: string, accept: boolean): void;
  setPoints(id: string, points: number): void;
  addTask(title: string, member: string | null, points: number, due?: string): string;
  approve(s: Suggestion): void;
  undoLast(): void;
  setRubric(name: string, criteria: Criterion[], sample?: boolean): void;
}

interface State {
  view: View;
  team: Team;
  people: Person[];
  tasks: Task[];
  /** Task whose sheet is open. */
  open: string | null;
  kalem: boolean;
  /** Person the proof and report views talk about. */
  member: string;
  rubric: { name: string; criteria: Criterion[]; sample: boolean };
  /** Moves a person has said yes to, with the tasks as they were before. */
  approved: { suggestion: Suggestion; before: Task[] }[];
  note: Note | null;
  /** Raised by the tour so the interface shows a guiding hand. */
  touring: boolean;
  /** A task that has just become proof, for the picture to celebrate. */
  fresh: { id: string; at: number } | null;
  lang: Lang;
  live: LiveInfo | null;
  backend: BoardBackend | null;
}

interface Actions {
  go: (view: View) => void;
  openTask: (id: string | null) => void;
  setKalem: (on: boolean) => void;
  setMember: (id: string) => void;
  start: (id: string) => void;
  putBack: (id: string) => void;
  progress: (id: string, value: number) => void;
  /** Returns false, and says why, when there is too little proof. */
  deliver: (id: string) => boolean;
  /** Hands a task to one person; can be undone from the note. */
  give: (id: string, member: string) => void;
  /** Finds somebody for every open task that belongs to nobody. */
  findOwners: () => void;
  addEvidence: (id: string, e: Omit<Evidence, 'id' | 'author' | 'at'> & { author?: string }) => void;
  /** A file as proof: uploaded in a real project, read by its name in the sample. */
  addFile: (id: string, file: File) => void;
  /** A link as proof. */
  addLink: (id: string, url: string) => void;
  removeEvidence: (id: string, evidenceId: string) => void;
  review: (id: string, by: string | null) => void;
  accept: (id: string, on: boolean) => void;
  setPoints: (id: string, points: number) => void;
  addTask: (title: string, member: string | null, points: number, due?: string) => string;
  approve: (s: Suggestion) => void;
  undoLast: () => void;
  setRubric: (name: string, criteria: Criterion[], sample?: boolean) => void;
  say: (text: string, tone?: Note['tone'], undo?: () => void) => void;
  clearNote: () => void;
  setTouring: (on: boolean) => void;
  reset: () => void;
  setLang: (lang: Lang) => void;
  /** Opens a real project: its team, people, tasks and rubric, and the backend its actions go through. */
  openLive: (live: LiveInfo, team: Team, people: Person[], tasks: Task[], rubric: State['rubric'], backend: BoardBackend) => void;
  /** Refreshes a real project after the server or Realtime changed it. */
  syncLive: (patch: Partial<Pick<State, 'team' | 'people' | 'tasks' | 'rubric' | 'live'>>) => void;
  /** Back to the sample team. */
  openDemo: () => void;
}

const demo = (): Omit<State, 'lang'> => ({
  view: 'home',
  team: atlas,
  people: demoPeople,
  tasks: seed,
  open: null,
  kalem: false,
  member: 'omar',
  rubric: SAMPLE_RUBRIC,
  approved: [],
  note: null,
  touring: false,
  fresh: null,
  live: null,
  backend: null,
});

let serial = 100;
let notes = 0;
const FIB = [1, 2, 3, 5, 8, 13];
export const nextPoints = (p: number, up: boolean) => {
  const i = FIB.findIndex((f) => f >= p);
  return FIB[Math.max(0, Math.min(FIB.length - 1, i + (up ? 1 : -1)))];
};

const patch = (tasks: Task[], id: string, f: (t: Task) => Task) => tasks.map((t) => (t.id === id ? f(t) : t));

/** The tasks as they would be if one of them went to somebody else. */
export const handOver = (tasks: Task[], id: string, member: string) => patch(tasks, id, (t) => ({ ...t, assignees: [{ member, share: 1 }] }));

// The sample board (and the presentations' copies of it) is written in English, so the store starts in English and
// leaves the page's direction alone. The real app picks the person's language as it starts (src/live/main.tsx).
export const useApp = create<State & Actions>((set, get) => ({
  ...demo(),
  lang: 'en',
  go: (view) => set({ view, open: null }),
  openTask: (open) => set({ open }),
  setKalem: (kalem) => set({ kalem }),
  setMember: (member) => set({ member }),
  start: (id) => {
    const b = get().backend;
    if (b) return b.start(id);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, status: 'doing', progress: t.progress ?? 0.1 })) });
  },
  putBack: (id) => {
    const b = get().backend;
    if (b) return b.putBack(id);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, status: 'todo', progress: undefined })) });
  },
  progress: (id, value) => {
    const b = get().backend;
    if (b) return b.progress(id, value);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, progress: Math.max(0, Math.min(1, value)), status: value >= 0.95 ? 'review' : 'doing' })) });
  },
  deliver: (id) => {
    const { tasks, say, backend, team } = get();
    if (backend) return backend.deliver(id);
    const task = tasks.find((t) => t.id === id)!;
    const confidence = evidenceConfidence(task);
    if (confidence < PENDING_THRESHOLD) {
      say(`Not yet. “${task.title}” has ${task.evidence.length ? 'too little proof' : 'no proof'}.`, 'warn');
      return false;
    }
    set({
      tasks: patch(tasks, id, (t) => ({ ...t, status: 'done', progress: 1, completedAt: team.today, locked: false })),
      fresh: { id, at: Date.now() },
    });
    const after = proveTask(get().tasks.find((t) => t.id === id)!);
    say(`${after.verified.toFixed(1)} points proven. It is in the picture.`, 'good');
    return true;
  },
  give: (id, member) => {
    const b = get().backend;
    if (b) return b.give(id, member);
    const { team } = get();
    const before = get().tasks;
    const after = handOver(before, id, member);
    const who = team.members.find((m) => m.id === member)!;
    const balance = (tasks: Task[]) => forecast(team, tasks).balance;
    set({ tasks: after });
    get().say(`${who.first} has it now. Balance ${balance(before)} to ${balance(after)}.`, 'plain', () => set({ tasks: before }));
  },
  findOwners: () => {
    const b = get().backend;
    if (b) return b.findOwners();
    const { team } = get();
    const before = get().tasks;
    const { ideas, tasks } = planOwners(team, before);
    if (!ideas.length) return;
    const name = (id: string) => team.members.find((m) => m.id === id)!.first;
    const who = ideas.map((i) => `${i.taskTitle} to ${name(i.member)}`);
    set({ tasks });
    get().say(`${who.slice(0, 2).join(', ')}${who.length > 2 ? ` and ${who.length - 2} more` : ''}. Everybody has the skills and the room.`, 'good', () => set({ tasks: before }));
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
      get().say('That claim is proven now.', 'good');
    }
  },
  addFile: (id, file) => {
    const b = get().backend;
    if (b) return b.addFile(id, file);
    const task = get().tasks.find((t) => t.id === id)!;
    const c = classify(file.name, task);
    get().addEvidence(id, { kind: c.kind, title: c.title, source: c.source, relevance: c.relevance });
    get().say(c.why);
  },
  addLink: (id, url) => {
    const b = get().backend;
    if (b) return b.addLink(id, url);
    const task = get().tasks.find((t) => t.id === id)!;
    const c = classify(url, task);
    get().addEvidence(id, { kind: c.kind, title: c.title, source: c.source, relevance: c.relevance });
    get().say(c.why);
  },
  removeEvidence: (id, evidenceId) => {
    const b = get().backend;
    if (b) return b.removeEvidence(id, evidenceId);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, evidence: t.evidence.filter((e) => e.id !== evidenceId) })) });
  },
  review: (id, by) => set({ tasks: patch(get().tasks, id, (t) => ({ ...t, execution: { ...t.execution, reviewedBy: by ?? undefined } })) }),
  accept: (id, on) => {
    const b = get().backend;
    if (b) return b.review(id, on);
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, execution: { ...t.execution, accepted: on } })) });
  },
  setPoints: (id, points) => {
    const b = get().backend;
    if (b) return b.setPoints(id, points);
    const old = get().tasks.find((t) => t.id === id)!.points;
    set({ tasks: patch(get().tasks, id, (t) => ({ ...t, points })) });
    get().say(`Difficulty corrected by the team: ${old} to ${points}.`);
  },
  addTask: (title, member, points, due) => {
    const b = get().backend;
    if (b) return b.addTask(title, member, points, due);
    serial += 1;
    const id = `ATL-${serial}`;
    const task: Task = {
      id, title, epic: 'Team', skills: [], status: 'todo', points,
      assignees: member ? [{ member, share: 1 }] : [],
      due: due ?? get().team.deadline, evidence: [], execution: {},
    };
    set({ tasks: [task, ...get().tasks] });
    return id;
  },
  approve: (suggestion) => {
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
  setRubric: (name, criteria, sample = false) => {
    const b = get().backend;
    if (b) return b.setRubric(name, criteria, sample);
    set({ rubric: { name, criteria, sample } });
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
    // The person the report shows may have left.
    if (p.people && !p.people.some((x) => x.id === get().member)) next.member = p.people[0]?.id ?? '';
    // The open sheet may belong to a task that was removed.
    if (p.tasks && get().open && !p.tasks.some((t) => t.id === get().open)) next.open = null;
    set(next);
  },
  openDemo: () => set({ ...demo(), view: get().view }),
}));

/** The open workspace's calendar and members. */
export const useTeam = () => useApp((s) => s.team);

/** The open workspace's people, as the interface draws them. */
export const usePeople = () => useApp((s) => s.people);

/** Finds a person of the open workspace. */
export function usePerson(): (id: string | undefined) => Person | undefined {
  const people = usePeople();
  return useCallback((id: string | undefined) => personIn(people, id), [people]);
}

/** The words of the interface in the open language. */
export function useT(): (key: Key, vars?: Record<string, string | number>) => string {
  const lang = useApp((s) => s.lang);
  return useCallback((key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
}

/** Open moves for the tasks as they are now. */
export const planFor = (team: Team, tasks: Task[]) => planRebalance(team, tasks);

/** What a file or link proves, from its name alone. The reason is always shown with the number. */
export function classify(name: string, task: Task): { kind: EvidenceKind; title: string; source: string; relevance: number; why: string } {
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
  return {
    kind, source, relevance, title: short,
    why: hits.length ? `${EVIDENCE_LABEL[kind]}. Its name mentions ${hits.slice(0, 2).join(' and ')}.` : `${EVIDENCE_LABEL[kind]}. Its name does not mention this task.`,
  };
}
