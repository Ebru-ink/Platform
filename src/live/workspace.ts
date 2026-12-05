import { Query, type Row } from './records.ts';
import { api } from './api.ts';
import { tables } from './client.ts';
import { ApiError } from './errors.ts';
import type { BriefRow, DecisionRow, EvidenceRow, MemberRow, MoveRow, ProjectRow, RubricRow, TaskRow } from './model.ts';

/** Everything a project's board shows, as rows. */
export interface Rows {
  project: ProjectRow;
  members: MemberRow[];
  tasks: TaskRow[];
  evidence: EvidenceRow[];
  decisions: DecisionRow[];
  rubric: RubricRow | null;
  moves: MoveRow[];
  briefs: BriefRow[];
}

const TABLES = ['members', 'tasks', 'evidence', 'decisions', 'rubrics', 'moves', 'briefs'] as const;
type Table = (typeof TABLES)[number];

async function all<T extends Row>(table: string, queries: string[]): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page: { rows: T[] } = await tables.listRows<T>({
      tableId: table,
      queries: [...queries, Query.limit(500), ...(cursor ? [Query.cursorAfter(cursor)] : [])],
    });
    out.push(...page.rows);
    if (page.rows.length < 500) return out;
    cursor = page.rows[page.rows.length - 1].$id;
  }
}

/** The projects the signed-in person is part of: their teams' project rows. */
export async function myProjects(teamIds: string[]): Promise<ProjectRow[]> {
  if (!teamIds.length) return [];
  try {
    return await all<ProjectRow>('projects', [Query.equal('$id', teamIds)]);
  } catch (e) {
    throw ApiError.from(e);
  }
}

/** Loads a project's board through its authorized data routes. */
export async function loadRows(project: string): Promise<Rows> {
  const of = [Query.equal('project', project)];
  try {
    const [p, members, tasks, evidence, decisions, rubrics, moves, briefs] = await Promise.all([
      tables.getRow<ProjectRow>({ tableId: 'projects', rowId: project }),
      all<MemberRow>('members', of),
      all<TaskRow>('tasks', [...of, Query.equal('removed', false)]),
      all<EvidenceRow>('evidence', [...of, Query.equal('removed', false)]),
      all<DecisionRow>('decisions', [...of, Query.equal('removed', false)]),
      all<RubricRow>('rubrics', [...of, Query.equal('active', true)]),
      all<MoveRow>('moves', [...of, Query.equal('status', 'open')]),
      all<BriefRow>('briefs', [...of, Query.orderDesc('day'), Query.limit(2)]),
    ]);
    return { project: p, members, tasks, evidence, decisions, rubric: rubrics[0] ?? null, moves, briefs };
  } catch (e) {
    throw ApiError.from(e);
  }
}

/** A change Realtime delivered: which table, the row, and whether it is gone. */
export interface Change {
  table: Table | 'projects';
  row: Row & Record<string, unknown>;
  deleted: boolean;
}

/** Applies a change to the rows: replaces, adds or removes the row; leaves the rest as it was. */
export function apply(rows: Rows, c: Change): Rows {
  const upsert = <T extends Row>(list: T[], keep: (r: T) => boolean): T[] => {
    const row = c.row as unknown as T;
    const rest = list.filter((r) => r.$id !== row.$id);
    return c.deleted || !keep(row) ? rest : [...rest, row];
  };
  switch (c.table) {
    case 'projects':
      return c.row.$id === rows.project.$id ? { ...rows, project: c.row as unknown as ProjectRow } : rows;
    case 'members':
      return { ...rows, members: upsert(rows.members, () => true) };
    case 'tasks':
      return { ...rows, tasks: upsert(rows.tasks, (r) => !r.removed) };
    case 'evidence':
      return { ...rows, evidence: upsert(rows.evidence, (r) => !r.removed) };
    case 'decisions':
      return { ...rows, decisions: upsert(rows.decisions, (r) => !r.removed) };
    case 'rubrics': {
      const r = c.row as unknown as RubricRow;
      return { ...rows, rubric: c.deleted || !r.active ? (rows.rubric?.$id === r.$id ? null : rows.rubric) : r };
    }
    case 'moves':
      return { ...rows, moves: upsert(rows.moves, (r) => r.status === 'open') };
    case 'briefs':
      return { ...rows, briefs: upsert(rows.briefs, () => true) };
  }
  return rows;
}

/** Check one revision while the board is visible, and fetch rows only when it changes. */
export function follow(project: string, onChange: (rows: Rows, owner: boolean) => void): () => void {
  let closed = false;
  let inFlight = false;
  let timer = 0;
  let previous = '';
  let delay = 6_000;
  const schedule = () => {
    if (!closed && !document.hidden) timer = window.setTimeout(check, delay + Math.random() * 1000);
  };
  const check = async () => {
    window.clearTimeout(timer);
    if (closed || document.hidden || inFlight) return;
    inFlight = true;
    try {
      const state = await api<{ revision: string; owner: boolean }>('/projects/' + encodeURIComponent(project) + '/revision');
      if (state.revision !== previous && !closed) {
        const rows = await loadRows(project);
        if (!closed) onChange(rows, state.owner);
        previous = state.revision;
      }
      delay = 6_000;
    } catch (e) {
      const problem = ApiError.from(e);
      if (problem.status === 401 || problem.status === 403 || problem.status === 404) closed = true;
      delay = Math.min(60_000, delay * 2);
    } finally {
      inFlight = false;
      schedule();
    }
  };
  document.addEventListener('visibilitychange', check);
  void check();
  return () => {
    closed = true;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', check);
  };
}
