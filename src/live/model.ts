import type { Models } from 'appwrite';
import { HEX, onInk, type InkName } from '../brand/palette.ts';
import type { Criterion } from '../engine/rubric.ts';
import type { Evidence, EvidenceKind, EvidenceSeen, Member, ProofTogether, Task, TaskStatus, Team } from '../engine/types.ts';
import type { Person } from '../app/people.ts';

/** Rows as the backend writes them (the same columns as Backend/schema/ebru.json). */
export interface ProjectRow extends Models.Row {
  name: string;
  course: string;
  /** What the team must make and hand in; null on projects from before it. */
  description?: string | null;
  starts: string;
  deadline: string;
  timezone: string;
  language: 'en' | 'ar';
  kalem: boolean;
  archived: boolean;
  createdBy: string;
}

export interface MemberRow extends Models.Row {
  project: string;
  userId: string;
  name: string;
  first: string;
  ink: InkName;
  /** What they can do, the skills they lead included. */
  skills: string[];
  /** The skills they lead; null on rows from before levels. */
  leads?: string[] | null;
  /** What they want to learn; null on rows from before levels. */
  learning?: string[] | null;
  active: boolean;
}

export interface TaskRow extends Models.Row {
  project: string;
  title: string;
  notes: string;
  stage: string;
  skills: string[];
  status: TaskStatus;
  points: number;
  /** pending: made without points, and the effort function is estimating it. */
  pointsBy: 'team' | 'kalem' | 'pending';
  /** Kalem's estimate as JSON (Backend kalem.Effort). */
  effort?: string | null;
  owners: string[];
  shares: number[];
  starts: string;
  due: string;
  doneAt: string | null;
  progress: number;
  locked: boolean;
  dependsOn: string[];
  reviewer: string;
  accepted: boolean;
  /** What the reviewer asked to change when they sent the work back. */
  reviewNote?: string | null;
  sortKey: number;
  version: number;
  createdBy: string;
  removed: boolean;
}

export interface EvidenceRow extends Models.Row {
  project: string;
  task: string;
  kind: EvidenceKind;
  title: string;
  note: string;
  url: string;
  file: string;
  source: string;
  author: string;
  at: string;
  relevance: number | null;
  /** llm: Kalem read it; none: Kalem did not (findings.skipped says why); empty while it reads. */
  judgedBy: string;
  concrete: number | null;
  /** What Kalem saw in it, and (JSON) what it shows and misses. */
  summary?: string | null;
  findings?: string | null;
  removed: boolean;
}

/** How long the proof function may take before the app stops saying Kalem is reading. */
const READ_WAIT_MS = 4 * 60_000;

/** What Kalem saw in a piece of proof, 'reading' while the proof function reads it, or why it did not read it. */
function seenOf(e: EvidenceRow): Evidence['seen'] {
  let found: { shows?: string[]; missing?: string[]; read?: EvidenceSeen['how']; skipped?: string } = {};
  try {
    found = e.findings ? JSON.parse(e.findings) : {};
  } catch {
    // A row from before findings existed: the summary alone.
  }
  if (!e.judgedBy) return Date.now() - Date.parse(e.$createdAt) < READ_WAIT_MS ? 'reading' : { unread: 'failed' };
  if (e.judgedBy === 'none') return { unread: found.skipped === 'ai_off' || found.skipped === 'kalem_off' ? found.skipped : 'failed' };
  if (!e.summary) return undefined;
  return { summary: e.summary, shows: found.shows ?? [], missing: found.missing ?? [], how: found.read ?? 'none' };
}

export interface DecisionRow extends Models.Row {
  project: string;
  body: string;
  madeOn: string;
  madeBy: string;
  source: string;
  tasks: string[];
  removed: boolean;
}

export interface RubricRow extends Models.Row {
  project: string;
  name: string;
  criteria: string;
  sample: boolean;
  active: boolean;
}

export interface MoveRow extends Models.Row {
  project: string;
  kind: 'move' | 'split' | 'owner' | 'due' | 'checkin' | 'proof';
  task: string;
  payload: string;
  reasons: string;
  basis: string;
  source: 'fairguard' | 'kalem';
  status: 'open' | 'applied' | 'dismissed' | 'stale';
}

export interface BriefRow extends Models.Row {
  project: string;
  day: string;
  language: 'en' | 'ar';
  body: string;
  hash: string;
}

export interface MovePayload {
  from?: string;
  to?: string;
  share?: number;
  due?: string;
  message?: string;
}

/** What unjudged proof counts for until Kalem has read it (the backend uses the same number). */
export const UNJUDGED_RELEVANCE = 0.5;

/** Today's date in a time zone, YYYY-MM-DD. */
export function todayIn(zone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** The engines' view of the project: its active members, today where the team lives. */
export function toTeam(p: ProjectRow, members: MemberRow[]): Team {
  const active = members.filter((m) => m.active);
  return {
    id: p.$id,
    name: p.name,
    project: p.course || p.name,
    members: active.map(
      (m): Member => ({
        id: m.$id, name: m.name, first: m.first, role: '', skills: m.skills ?? [], leads: m.leads ?? [], learning: m.learning ?? [], color: HEX[m.ink], tint: HEX.bone,
      }),
    ),
    today: todayIn(p.timezone),
    deadline: p.deadline,
  };
}

interface TogetherFound extends Omit<ProofTogether, 'ask'> {
  of?: string[];
  ask?: string | null;
}

/**
 * Kalem's check of a task's proof read together: the newest one that read exactly the proof the task has now. One
 * that read other pieces (one was added or removed since) is left out until the proof function reads them again.
 */
function togetherOf(rows: EvidenceRow[]): ProofTogether | undefined {
  const now = new Set(rows.map((e) => e.$id));
  let best: { at: string; v: TogetherFound } | undefined;
  for (const e of rows) {
    let v: TogetherFound | undefined;
    try {
      v = e.findings ? (JSON.parse(e.findings) as { together?: TogetherFound }).together : undefined;
    } catch {
      v = undefined;
    }
    if (!v?.of || v.of.length !== now.size || !v.of.every((id) => now.has(id))) continue;
    if (!best || e.$updatedAt > best.at) best = { at: e.$updatedAt, v };
  }
  if (!best) return undefined;
  const v = best.v;
  return { complete: v.complete, summary: v.summary, covered: v.covered ?? [], missing: v.missing ?? [], ask: v.ask || undefined };
}

/** The engines' view of the board: removed work and proof left out, owners who left dropped. */
export function toTasks(rows: TaskRow[], evidence: EvidenceRow[], members: MemberRow[]): Task[] {
  const active = new Set(members.filter((m) => m.active).map((m) => m.$id));
  const proof = new Map<string, Evidence[]>();
  const proofRows = new Map<string, EvidenceRow[]>();
  for (const e of evidence) {
    if (e.removed) continue;
    proofRows.set(e.task, [...(proofRows.get(e.task) ?? []), e]);
    const list = proof.get(e.task) ?? [];
    list.push({
      id: e.$id, kind: e.kind, title: e.title, source: e.source || 'Link', author: e.author, at: e.at.slice(0, 10), relevance: e.relevance ?? UNJUDGED_RELEVANCE, seen: seenOf(e),
      file: e.file || undefined, url: e.url || undefined,
    });
    proof.set(e.task, list);
  }
  return rows
    .filter((t) => !t.removed)
    .sort((a, b) => a.sortKey - b.sortKey)
    .map(
      (t): Task => ({
        id: t.$id,
        title: t.title,
        epic: t.stage || '',
        skills: t.skills ?? [],
        status: t.status,
        points: t.points,
        ...estimateOf(t),
        assignees: t.owners.map((member, i) => ({ member, share: t.shares[i] ?? 0 })).filter((a) => active.has(a.member)),
        due: t.due,
        start: t.starts || undefined,
        completedAt: t.doneAt?.slice(0, 10),
        progress: t.progress,
        evidence: proof.get(t.$id) ?? [],
        together: togetherOf(proofRows.get(t.$id) ?? []),
        execution: { reviewedBy: t.reviewer || undefined, accepted: t.accepted },
        locked: t.locked,
        dependsOn: t.dependsOn,
        description: t.notes || undefined,
        createdBy: t.createdBy || undefined,
        reviewNote: t.reviewNote || undefined,
      }),
    );
}

/** How long the effort function may take before the app stops saying Kalem is estimating. */
const ESTIMATE_WAIT_MS = 3 * 60_000;

/** Kalem's estimate of a task, from the effort column; or that it is still coming, or did not come. */
function estimateOf(t: TaskRow): Pick<Task, 'estimate' | 'difficulty'> {
  if (t.pointsBy === 'pending') {
    const age = Date.now() - Date.parse(t.$createdAt);
    return { estimate: age < ESTIMATE_WAIT_MS ? 'estimating' : 'failed' };
  }
  if (!t.effort) return {};
  try {
    const e = JSON.parse(t.effort) as { difficulty?: number; hours?: [number, number]; confidence?: string; why?: string; split?: string | null; factors?: { label: string; value: number }[]; failed?: boolean; skipped?: string };
    // The effort function settled the task without an estimate; once a person sets the points, it is theirs.
    if (e.failed || e.skipped) return t.pointsBy === 'team' && t.version > 1 ? {} : { estimate: e.failed ? 'failed' : 'off' };
    const confidence = e.confidence === 'low' || e.confidence === 'high' ? e.confidence : 'medium';
    return {
      estimate: { difficulty: Math.min(5, Math.max(1, Math.round(e.difficulty ?? 3))), hours: e.hours ?? [0, 0], confidence, why: e.why ?? '', split: e.split ?? undefined },
      difficulty: (e.factors ?? []).slice(0, 3).map((f) => ({ label: f.label, value: f.value })),
    };
  } catch {
    return {};
  }
}

const CAMEOS = 12;

/** A paper collage of nobody in particular, the same one for a member every time. */
function cameo(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `./ebru/show/cameo-${(h % CAMEOS) + 1}.webp`;
}

/** The people of the project as the interface draws them. */
export function toPeople(members: MemberRow[]): Person[] {
  return members
    .filter((m) => m.active)
    .map((m) => ({ id: m.$id, name: m.name, first: m.first, role: '', ink: m.ink, hex: HEX[m.ink], text: onInk(m.ink), portrait: cameo(m.$id) }));
}

/** The rubric's criteria. */
export function toCriteria(row: RubricRow | null): Criterion[] {
  if (!row) return [];
  try {
    return JSON.parse(row.criteria) as Criterion[];
  } catch {
    return [];
  }
}
