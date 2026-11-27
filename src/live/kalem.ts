import { Channel, ExecutionMethod, Query, type Models, type RealtimeResponseEvent } from 'appwrite';
import { functions, realtime, tables } from './client.ts';
import { APPWRITE, FUNCTIONS } from './config.ts';
import { ApiError } from './errors.ts';
import { gateway } from './gateway.ts';

/** One thing Kalem did while answering, as the kalem function writes it on the answer's row. */
export interface Step {
  n: number;
  tool: string;
  state: 'running' | 'done' | 'failed';
  refs?: string[];
  /** The titles of refs, in the same order. */
  names?: string[];
  query?: string;
  count?: number;
  note?: string;
  ms?: number;
}

/** What a ref in an answer is, and where it opens. */
export interface RefInfo {
  kind: 'task' | 'person' | 'evidence' | 'decision' | 'criterion' | 'move';
  id: string;
  title: string;
  /** The task a piece of evidence or a move belongs to. */
  task?: string;
}

/** A question and Kalem's answer to it, live while Kalem works. */
export interface Run {
  question: string;
  questionId: string;
  answerId: string;
  status: 'working' | 'done' | 'failed';
  /** The answer so far; empty while Kalem only looks. */
  text: string;
  steps: Step[];
  refs: Record<string, RefInfo>;
  cited: string[];
  moves: string[];
  /** Why it failed, as a code the app turns into words. */
  error?: string;
  at: string;
}

interface ThreadRow extends Models.Row {
  project: string;
  userId: string;
  role: 'user' | 'kalem';
  body: string;
  cites?: string | null;
  moves?: string[];
  model?: string | null;
  at: string;
  status?: 'working' | 'done' | 'failed' | null;
  steps?: string | null;
}

const WORKING = '…';

function parse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Reads the answer's row into the parts of a run. */
function answerOf(row: ThreadRow): Pick<Run, 'status' | 'text' | 'steps' | 'refs' | 'cited' | 'moves' | 'error'> {
  const cites = parse<{ refs?: Record<string, RefInfo>; cited?: string[]; error?: string }>(row.cites, {});
  return {
    status: row.status ?? 'done',
    text: row.body === WORKING ? '' : row.body,
    steps: parse<Step[]>(row.steps, []),
    refs: cites.refs ?? {},
    cited: cites.cited ?? [],
    moves: row.moves ?? [],
    error: cites.error,
  };
}

/** How long a run may stay silent before the app says Kalem stopped. The function's own limit is 150 seconds. */
const PATIENCE_MS = 160_000;

/**
 * Kalem's answers, live. ask() keeps the question, starts the run as an asynchronous execution, and follows the answer's
 * row through Realtime: each step, then the streamed text, then the citations and proposed moves.
 */
export class KalemRuns {
  /** The person's last questions in a project, oldest first, with their answers. */
  async history(project: string, userId: string): Promise<Run[]> {
    const page = await tables.listRows<ThreadRow>({
      databaseId: APPWRITE.database,
      tableId: 'threads',
      queries: [Query.equal('project', project), Query.equal('userId', userId), Query.orderDesc('at'), Query.limit(30)],
    });
    const rows = [...page.rows].reverse();
    const runs: Run[] = [];
    for (let i = 0; i < rows.length; i++) {
      const q = rows[i];
      const a = rows[i + 1];
      if (q.role !== 'user' || !a || a.role !== 'kalem') continue;
      runs.push({ question: q.body, questionId: q.$id, answerId: a.$id, at: q.at, ...answerOf(a) });
      i++;
    }
    return runs;
  }

  /**
   * Asks, then calls onUpdate with the run every time it changes, until it is done or failed. Returns a way to stop
   * listening. Problems before the run starts (the budget, Kalem switched off) throw ApiError.
   */
  async ask(project: string, question: string, lang: string, onUpdate: (run: Run) => void): Promise<() => void> {
    const ids = await gateway.call<{ question: string; answer: string }>(FUNCTIONS.kalem, 'POST', '/ask', { project, question });
    let run: Run = { question, questionId: ids.question, answerId: ids.answer, at: new Date().toISOString(), status: 'working', text: '', steps: [], refs: {}, cited: [], moves: [] };
    let closed = false;
    let lastHeard = Date.now();
    let sub: { close(): Promise<void> } | null = null;
    let watchdog = 0;
    const stop = () => {
      if (closed) return;
      closed = true;
      window.clearInterval(watchdog);
      void sub?.close();
    };
    const update = (row: ThreadRow) => {
      if (closed) return;
      lastHeard = Date.now();
      run = { ...run, ...answerOf(row) };
      onUpdate(run);
      if (run.status !== 'working') stop();
    };
    // Listen before starting, so no step is missed; then read the row once in case one already was.
    sub = await realtime.subscribe(Channel.tablesdb(APPWRITE.database).table('threads').row(ids.answer), (event: RealtimeResponseEvent<ThreadRow>) => {
      if (event.payload?.$id === ids.answer) update(event.payload);
    });
    watchdog = window.setInterval(() => {
      if (Date.now() - lastHeard > PATIENCE_MS) {
        run = { ...run, status: 'failed', error: 'kalem_slow' };
        onUpdate(run);
        stop();
      }
    }, 5000);
    onUpdate(run);
    try {
      await functions.createExecution({
        functionId: FUNCTIONS.kalem,
        body: JSON.stringify({ question: ids.question, lang }),
        async: true,
        xpath: `/runs/${ids.answer}`,
        method: ExecutionMethod.POST,
        headers: { 'content-type': 'application/json' },
      });
      const row = await tables.getRow<ThreadRow>({ databaseId: APPWRITE.database, tableId: 'threads', rowId: ids.answer });
      update(row);
    } catch (e) {
      const error = ApiError.from(e);
      run = { ...run, status: 'failed', error: error.code };
      onUpdate(run);
      stop();
    }
    return stop;
  }
}

export const runs = new KalemRuns();

/** Splits an answer into text and citations: "Nour [P1] has it" → ["Nour ", {ref: "P1"}, " has it"]. */
export function splitCitations(text: string): (string | { ref: string })[] {
  const out: (string | { ref: string })[] = [];
  const re = /\[([A-Z]\d{1,4})\]/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ ref: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** The titles the steps already know, so citations read well while the answer is still streaming. */
export function namesFromSteps(steps: Step[]): Record<string, string> {
  const names: Record<string, string> = {};
  for (const s of steps) s.refs?.forEach((r, i) => (names[r] = s.names?.[i] ?? r));
  return names;
}
