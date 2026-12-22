import { Query, type Row } from './records.ts';
import { tables } from './client.ts';
import { FUNCTIONS } from './config.ts';
import { ApiError } from './errors.ts';
import { gateway } from './gateway.ts';

// tool step recorded on a kalem answer row
export interface Step {
  n: number;
  tool: string;
  state: 'running' | 'done' | 'failed';
  refs?: string[];
  // display titles matching refs by index
  names?: string[];
  query?: string;
  count?: number;
  note?: string;
  ms?: number;
}

// citation target metadata
export interface RefInfo {
  kind: 'task' | 'person' | 'evidence' | 'decision' | 'criterion' | 'move' | 'action';
  id: string;
  title: string;
  // parent task id for evidence or move refs
  task?: string;
}

// proposed board or rubric mutation awaiting confirmation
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
  // undefined until confirmed or skipped
  state?: 'done' | 'skipped';
}

export interface VisualBar {
  ref?: string;
  id?: string;
  label: string;
  value: number;
  max?: number;
  share?: number;
  extra?: number;
  status?: string;
}

// structured chart attached to a kalem response
export interface Visual {
  kind: 'workload' | 'progress' | 'proof' | 'rubric' | 'points';
  balance?: number;
  total?: number;
  bars: VisualBar[];
}

// live state of a single kalem question/answer run
export interface Run {
  question: string;
  questionId: string;
  answerId: string;
  chat: string;
  status: 'working' | 'done' | 'failed';
  // streamed answer text, empty while only running tools
  text: string;
  steps: Step[];
  refs: Record<string, RefInfo>;
  cited: string[];
  moves: string[];
  actions: KalemAction[];
  visuals: Visual[];
  // i18n error code on failure
  error?: string;
  at: string;
  // attached filenames sent with this question
  files: string[];
}

// client-extracted file text attached to a question
export interface Attachment {
  name: string;
  text: string;
}

// request limits matching backend kalem limits
export const ASK_LIMITS = { question: 4000, files: 3, text: 16000, name: 120 } as const;

// kalem conversation summary
export interface Chat {
  id: string;
  title: string;
  at: string;
}

interface ThreadRow extends Row {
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

// map a thread answer row into run fields
function answerOf(row: ThreadRow): Pick<Run, 'status' | 'text' | 'steps' | 'refs' | 'cited' | 'moves' | 'actions' | 'visuals' | 'error'> {
  const cites = parse<{ refs?: Record<string, RefInfo>; cited?: string[]; actions?: KalemAction[]; visuals?: Visual[]; error?: string }>(row.cites, {});
  return {
    status: row.status ?? 'done',
    text: row.body === WORKING ? '' : row.body,
    steps: parse<Step[]>(row.steps, []),
    refs: cites.refs ?? {},
    cited: cites.cited ?? [],
    moves: row.moves ?? [],
    actions: cites.actions ?? [],
    visuals: cites.visuals ?? [],
    error: cites.error,
  };
}

// fallback chat id for legacy messages without a chat column
export const EARLIER = 'earlier';

const CHAT_PAGE = 100;

// merge older chat page, keeping newest order and earliest question as title
export function mergeChats(shown: Chat[], older: Chat[]): Chat[] {
  const out = [...shown];
  for (const c of older) {
    const i = out.findIndex((x) => x.id === c.id);
    if (i < 0) out.push(c);
    else out[i] = { ...out[i], title: c.title };
  }
  return out;
}

// client poll timeout (backend function limit is 150s)
const PATIENCE_MS = 160_000;

// client for kalem chats, history, and polled answer runs
export class KalemRuns {
  // fetch one page of user chats, newest first
  async chats(project: string, userId: string, after?: string): Promise<{ chats: Chat[]; next?: string }> {
    const queries = [Query.equal('project', project), Query.equal('userId', userId), Query.equal('role', 'user'), Query.orderDesc('at'), Query.limit(CHAT_PAGE), Query.select(['$id', 'chat', 'body', 'at'])];
    if (after) queries.push(Query.cursorAfter(after));
    const page = await tables.listRows<ThreadRow>({ tableId: 'threads', queries });
    const chats = new Map<string, Chat>();
    // newest first: keep first-seen timestamp and last-seen body as chat title
    for (const row of page.rows) {
      const id = row.chat || EARLIER;
      const known = chats.get(id);
      chats.set(id, { id, title: row.body, at: known?.at ?? row.at });
    }
    const last = page.rows.at(-1);
    return { chats: [...chats.values()], next: page.rows.length === CHAT_PAGE && last ? last.$id : undefined };
  }

  // fetch messages for one chat, oldest first
  async history(project: string, userId: string, chat: string): Promise<Run[]> {
    const queries = [Query.equal('project', project), Query.equal('userId', userId), Query.orderDesc('at'), Query.limit(40)];
    queries.push(chat === EARLIER ? Query.isNull('chat') : Query.equal('chat', chat));
    const page = await tables.listRows<ThreadRow>({ tableId: 'threads', queries });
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

  // record action confirmation or skip on the server
  mark(answer: string, action: string | string[], state: 'done' | 'skipped') {
    const body = Array.isArray(action) ? { actions: action, state } : { action, state };
    return gateway.call<{ state: string }>(FUNCTIONS.kalem, 'POST', `/answers/${answer}/actions`, body);
  }

  // start a kalem run and poll its answer row until done or failed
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
      visuals: [],
      files: files.map((f) => f.name),
    };
    let closed = false;
    const started = Date.now();
    let version = '';
    let timer = 0;
    const stop = () => {
      if (closed) return;
      closed = true;
      window.clearTimeout(timer);
    };
    const failed = (error: string) => {
      run = { ...run, status: 'failed', error };
      onUpdate(run);
      stop();
    };
    const poll = async () => {
      if (closed) return;
      if (Date.now() - started > PATIENCE_MS) return failed('kalem_slow');
      try {
        const row = await tables.getRow<ThreadRow>({ tableId: 'threads', rowId: ids.answer });
        if (closed) return;
        if (row.$updatedAt !== version) {
          version = row.$updatedAt;
          run = { ...run, ...answerOf(row) };
          onUpdate(run);
          if (run.status !== 'working') return stop();
        }
      } catch (e) {
        const error = ApiError.from(e);
        if (!closed && (error.status === 401 || error.status === 403 || error.status === 404)) return failed(error.code);
      }
      if (!closed) timer = window.setTimeout(poll, document.hidden ? 6000 : 2000);
    };
    onUpdate(run);
    try {
      await gateway.call(FUNCTIONS.kalem, 'POST', `/runs/${ids.answer}`, { question: ids.question, lang });
      void poll();
    } catch (e) {
      const error = ApiError.from(e);
      failed(error.code);
    }
    return { stop, chat: ids.chat };
  }
}

export const runs = new KalemRuns();

// split answer text into plain strings and [ref] citation tokens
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

// fallback ref titles collected from tool steps while streaming
export function namesFromSteps(steps: Step[]): Record<string, string> {
  const names: Record<string, string> = {};
  for (const s of steps) s.refs?.forEach((r, i) => (names[r] = s.names?.[i] ?? r));
  return names;
}
