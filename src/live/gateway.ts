import { ExecutionMethod } from 'appwrite';
import { functions } from './client.ts';
import { ApiError } from './errors.ts';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Calls the backend's functions. Appwrite runs each call as the signed-in person, so the function knows who asks
 * without the app sending any ID it could fake. Answers are JSON; problems come back as ApiError.
 */
export class Gateway {
  async call<T>(fn: string, method: Method, path: string, body?: unknown): Promise<T> {
    let execution;
    try {
      execution = await functions.createExecution({
        functionId: fn,
        body: body === undefined ? '' : JSON.stringify(body),
        async: false,
        xpath: path,
        method: ExecutionMethod[method],
        headers: { 'content-type': 'application/json' },
      });
    } catch (e) {
      throw ApiError.from(e);
    }
    const status = execution.responseStatusCode;
    const text = execution.responseBody;
    if (execution.status === 'failed' && !text) throw new ApiError(500, 'failed', 'That did not work. Please try again.');
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        throw new ApiError(status || 500, 'bad_answer', 'The answer could not be read. Please try again.');
      }
    }
    if (status >= 400) {
      const e = (data as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null)?.error;
      throw new ApiError(status, e?.code ?? 'error', e?.message ?? 'That did not work. Please try again.', e?.fields ?? {});
    }
    return data as T;
  }
}

export const gateway = new Gateway();
