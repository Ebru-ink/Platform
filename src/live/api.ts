import { PLATFORM_API } from './config.ts';
import { ApiError } from './errors.ts';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface Problem {
  error?: string | { code?: string; message?: string; fields?: Record<string, string> };
}

let refreshing: Promise<Response> | undefined;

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

export async function api<T>(path: string, method: Method = 'GET', body?: unknown, session = true, headers?: Record<string, string>): Promise<T> {
  try {
    let res = await send(path, method, body, headers);
    if (res.status === 401 && session && path !== '/auth/refresh') {
      const renewed = await refresh();
      if (renewed.ok) res = await send(path, method, body, headers);
      else if (renewed.status !== 401) res = renewed;
      if (res.status === 401 && path !== '/auth/account') window.dispatchEvent(new Event('ebru:session-expired'));
    }
    const data: unknown = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) {
      const problem = (data as Problem | null)?.error;
      if (typeof problem === 'string') throw new ApiError(res.status, problem, 'That did not work. Please try again.');
      throw new ApiError(res.status, problem?.code ?? 'error', problem?.message ?? 'That did not work. Please try again.', problem?.fields);
    }
    if (data === null && res.status !== 204) throw new ApiError(res.status, 'bad_answer', 'The answer could not be read. Please try again.');
    return data as T;
  } catch (error) {
    throw ApiError.from(error);
  }
}
