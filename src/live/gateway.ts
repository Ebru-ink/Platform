import { api, type Method, type Step } from './api.ts';

export class Gateway {
  call<T>(fn: string, method: Method, path: string, body?: unknown, headers?: Record<string, string>) {
    return api<T>('/actions/' + encodeURIComponent(fn) + path, method, body, true, headers);
  }

  // invoke a long-running action that streams progress steps via ndjson
  follow<T>(fn: string, method: Method, path: string, body: unknown, onStep: (step: Step) => void) {
    return api<T>('/actions/' + encodeURIComponent(fn) + path, method, body, true, undefined, onStep);
  }
}

export const gateway = new Gateway();
