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
  kind: 'task' | 'person' | 'evidence' | 'decision' | 'criterion' | 'move' | 'action';
  id: string;
  title: string;
  /** The task a piece of evidence or a move belongs to. */
  task?: string;
}

/** A change Kalem prepared for the person to confirm, with real IDs (Backend shared/kalem/actions.go). */
export interface KalemAction {
  id: string;
  kind: 'create_task' | 'edit_task' | 'start_task' | 'add_criteria' | 'record_decision';
  task?: string;
  taskTitle?: string;
  title?: string;
  notes?: string;
  owner?: string;
  ownerName?: string;
  due?: string;
  points?: number;
  criteria?: { name: string; marks: number; asks?: string }[];
  text?: string;
  why?: string;
  /** Empty until the person decides. */
  state?: 'done' | 'skipped';
}

/** A question and Kalem's answer to it, live while Kalem works. */
export interface Run {
  question: string;
  questionId: string;
  answerId: string;
  chat: string;
  status: 'working' | 'done' | 'failed';
  /** The answer so far; empty while Kalem only looks. */
  text: string;
  steps: Step[];
  refs: Record<string, RefInfo>;
  cited: string[];
  moves: string[];
  actions: KalemAction[];
  /** Why it failed, as a code the app turns into words. */
  error?: string;
  at: string;
  /** The names of the files asked about with the question. */
  files: string[];
}

/** A file read in the browser and sent with a question: only its name and its text go, never the file. */
export interface Attachment {
  name: string;
  text: string;
}

/** What the kalem function takes with one question (Backend shared/kalem: MaxQuestion, MaxFiles, MaxFileWords). */
export const ASK_LIMITS = { question: 4000, files: 3, text: 16000, name: 120 } as const;

/** A conversation with Kalem: its first question names it. */
export interface Chat {
  id: string;
  title: string;
  at: string;
}

interface ThreadRow extends Models.Row {
  project: string;
  userId: string;
  chat?: string | null;
  role: 'user' | 'kalem';
  body: string;
  cites?: string | null;
  moves?: string[];
  model?: string | null;
  at: string;
  status?: 'working' | 'done' | 'failed' | null;
  steps?: string | null;
  files?: string | null;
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
function answerOf(row: ThreadRow): Pick<Run, 'status' | 'text' | 'steps' | 'refs' | 'cited' | 'moves' | 'actions' | 'error'> {
  const cites = parse<{ refs?: Record<string, RefInfo>; cited?: string[]; actions?: KalemAction[]; error?: string }>(row.cites, {});
  return {
    status: row.status ?? 'done',
    text: row.body === WORKING ? '' : row.body,
    steps: parse<Step[]>(row.steps, []),
    refs: cites.refs ?? {},
    cited: cites.cited ?? [],
    moves: row.moves ?? [],
    actions: cites.actions ?? [],
    error: cites.error,
  };
}

/** Conversations before chats existed have no chat: they read as one, "earlier". */
export const EARLIER = 'earlier';

/** How many questions one page of chats reads. */
const CHAT_PAGE = 100;

/** Joins an older page of chats to the ones already shown: a chat in both keeps its place and takes the older title. */
export function mergeChats(shown: Chat[], older: Chat[]): Chat[] {
  const out = [...shown];
  for (const c of older) {
    const i = out.findIndex((x) => x.id === c.id);
    if (i < 0) out.push(c);
    else out[i] = { ...out[i], title: c.title };
  }
  return out;
}

/** How long a run may stay silent before the app says Kalem stopped. The function's own limit is 150 seconds. */
const PATIENCE_MS = 160_000;

/**
 * Kalem's answers, live. ask() keeps the question, starts the run as an asynchronous execution, and follows the answer's
 * row through Realtime: each step, then the streamed text, then the citations and proposed moves.
 */
export class KalemRuns {
  /**
   * One page of the person's conversations in a project, newest first, read from their questions. A conversation can
   * go on into the next page: mergeChats() joins the pages, keeping each one's newest time and its first question.
   */
  async chats(project: string, userId: string, after?: string): Promise<{ chats: Chat[]; next?: string }> {
    const queries = [Query.equal('project', project), Query.equal('userId', userId), Query.equal('role', 'user'), Query.orderDesc('at'), Query.limit(CHAT_PAGE), Query.select(['$id', 'chat', 'body', 'at'])];
    if (after) queries.push(Query.cursorAfter(after));
    const page = await tables.listRows<ThreadRow>({ databaseId: APPWRITE.database, tableId: 'threads', queries });
    const chats = new Map<string, Chat>();
    // Newest first: the first row seen of a chat is its last message; its first question comes last.
    for (const row of page.rows) {
      const id = row.chat || EARLIER;
      const known = chats.get(id);
      chats.set(id, { id, title: row.body, at: known?.at ?? row.at });
    }
    const last = page.rows.at(-1);
    return { chats: [...chats.values()], next: page.rows.length === CHAT_PAGE && last ? last.$id : undefined };
  }

  /** One conversation, oldest first, with its answers. */
  async history(project: string, userId: string, chat: string): Promise<Run[]> {
    const queries = [Query.equal('project', project), Query.equal('userId', userId), Query.orderDesc('at'), Query.limit(40)];
    queries.push(chat === EARLIER ? Query.isNull('chat') : Query.equal('chat', chat));
    const page = await tables.listRows<ThreadRow>({ databaseId: APPWRITE.database, tableId: 'threads', queries });
    const rows = [...page.rows].reverse();
    const runs: Run[] = [];
    for (let i = 0; i < rows.length; i++) {
      const q = rows[i];
      const a = rows[i + 1];
      if (q.role !== 'user' || !a || a.role !== 'kalem') continue;
      runs.push({ question: q.body, questionId: q.$id, answerId: a.$id, chat, at: q.at, files: parse<Attachment[]>(q.files, []).map((f) => f.name), ...answerOf(a) });
      i++;
    }
    return runs;
  }

  /** Keeps what the person did with a prepared change, so it is never offered twice. */
  mark(answer: string, action: string | string[], state: 'done' | 'skipped') {
    const body = Array.isArray(action) ? { actions: action, state } : { action, state };
    return gateway.call<{ state: string }>(FUNCTIONS.kalem, 'POST', `/answers/${answer}/actions`, body);
  }

  /**
   * Asks in a conversation (none starts a new one), then calls onUpdate with the run every time it changes, until it
   * is done or failed. Returns a way to stop listening, and the conversation. Problems before the run starts (the
   * budget, Kalem switched off, no AI for the person) throw ApiError.
   */
  async ask(project: string, question: string, lang: string, chat: string | null, onUpdate: (run: Run) => void, files: Attachment[] = []): Promise<{ stop: () => void; chat: string }> {
    const ids = await gateway.call<{ question: string; answer: string; chat: string }>(FUNCTIONS.kalem, 'POST', '/ask', { project, question, chat: chat && chat !== EARLIER ? chat : undefined, files: files.length ? files : undefined });
    let run: Run = {
      question,
      questionId: ids.question,
      answerId: ids.answer,
      chat: ids.chat,
      at: new Date().toISOString(),
      status: 'working',
      text: '',
      steps: [],
      refs: {},
      cited: [],
      moves: [],
      actions: [],
      files: files.map((f) => f.name),
    };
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
    return { stop, chat: ids.chat };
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
