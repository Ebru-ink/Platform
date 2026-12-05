import { api, type Method } from './api.ts';

export class Gateway {
  call<T>(fn: string, method: Method, path: string, body?: unknown, headers?: Record<string, string>) {
    return api<T>('/actions/' + encodeURIComponent(fn) + path, method, body, true, headers);
  }
}

export const gateway = new Gateway();
