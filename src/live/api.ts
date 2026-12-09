import { PLATFORM_API } from './config.ts';
import { ApiError } from './errors.ts';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** One step a long action reports while it works, as the API sends it ({"step": "write", "field": "notes"}). */
export type Step = Record<string, unknown>;

interface Problem {
  error?: string | { code?: string; message?: string; fields?: Record<string, string> };
}

let refreshing: Promise<Response> | undefined;

/** Turns an answer into its data, or into the problem it carries. */
function settle<T>(status: number, data: unknown): T {
  if (status >= 400) {
    const problem = (data as Problem | null)?.error;
    if (typeof problem === 'string') throw new ApiError(status, problem, 'That did not work. Please try again.');
    throw new ApiError(status, problem?.code ?? 'error', problem?.message ?? 'That did not work. Please try again.', problem?.fields);
  }
  if (data === null && status !== 204) throw new ApiError(status, 'bad_answer', 'The answer could not be read. Please try again.');
  return data as T;
}

const CUT = () => new ApiError(502, 'answer_cut', 'The connection dropped before the answer came. Please try again.');

/**
 * Reads an action that reports its steps: one JSON line per step while it works, then a line with the answer and its
 * status. A connection that ends before that line ends the wait with answer_cut, so nobody waits for an answer that
 * cannot come.
 */
async function followed<T>(res: Response, onStep: (step: Step) => void): Promise<T> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  let answer: { status: number; body: unknown } | undefined;
  const read = (line: string) => {
    if (!line.trim()) return;
    let item: { progress?: Step; status?: number; body?: unknown };
    try {
      item = JSON.parse(line) as typeof item;
    } catch {
      throw new ApiError(502, 'bad_answer', 'The answer could not be read. Please try again.');
    }
    if (item.progress) onStep(item.progress);
    else if (typeof item.status === 'number') answer = { status: item.status, body: item.body ?? null };
  };
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch {
      throw CUT();
    }
    rest += decoder.decode(chunk.value, { stream: !chunk.done });
    let end = rest.indexOf('\n');
    while (end >= 0) {
      read(rest.slice(0, end));
      rest = rest.slice(end + 1);
      end = rest.indexOf('\n');
    }
    if (chunk.done) break;
  }
  read(rest);
  if (!answer) throw CUT();
  return settle<T>(answer.status, answer.body);
}

function send(path: string, method: Method, body?: unknown, headers?: Record<string, string>) {
  return fetch(PLATFORM_API + '/v1/platform' + path, {
    method,
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function refresh() {
  refreshing ??= send('/auth/refresh', 'POST').finally(() => { refreshing = undefined; });
  return refreshing;
}

/**
 * Calls the API. With onStep, the action may report its steps while it works and onStep hears each one; an action
 * that reports none answers as usual.
 */
export async function api<T>(path: string, method: Method = 'GET', body?: unknown, session = true, headers?: Record<string, string>, onStep?: (step: Step) => void): Promise<T> {
  const asked = onStep ? { ...headers, Accept: 'application/x-ndjson, application/json' } : headers;
  try {
    let res = await send(path, method, body, asked);
    if (res.status === 401 && session && path !== '/auth/refresh') {
      const renewed = await refresh();
      if (renewed.ok) res = await send(path, method, body, asked);
      else if (renewed.status !== 401) res = renewed;
      if (res.status === 401 && path !== '/auth/account') window.dispatchEvent(new Event('ebru:session-expired'));
    }
    if (onStep && res.ok && res.body && res.headers.get('Content-Type')?.includes('application/x-ndjson')) return await followed<T>(res, onStep);
    const data: unknown = res.status === 204 ? null : await res.json().catch(() => null);
    return settle<T>(res.status, data);
  } catch (error) {
    throw ApiError.from(error);
  }
}
