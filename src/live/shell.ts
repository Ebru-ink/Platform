import { api } from './api.ts';
import { ApiError } from './errors.ts';

// native app shell bridge (windows, android, ios, macos) for splash handoff and google oauth
export type ShellPlatform = 'windows' | 'android' | 'ios' | 'macos';

export interface Shell {
  platform: ShellPlatform;
  version: string;
}

const MARK = /\bEbruApp\/([\w.-]+) \((windows|android|ios|macos)\)/i;

function detect(): Shell | null {
  const found = typeof navigator === 'undefined' ? null : MARK.exec(navigator.userAgent);
  return found ? { version: found[1], platform: found[2].toLowerCase() as ShellPlatform } : null;
}

// active native shell info, or null in a regular browser
export const shell = detect();
if (shell && typeof document !== 'undefined') {
  document.documentElement.dataset.shell = shell.platform;
}

type Outgoing = { type: 'ready' } | { type: 'google'; id: string; lang: 'en' | 'ar' };
type Reply = { id: string; type: 'handoff'; code: string } | { id: string; type: 'failed'; reason: 'cancelled' | 'failed' | 'offline' | 'invite_only' };

interface Engines {
  chrome?: { webview?: { postMessage(message: unknown): void; addEventListener(type: 'message', listener: (e: MessageEvent) => void): void } };
  webkit?: { messageHandlers?: { ebru?: { postMessage(message: unknown): Promise<unknown> } } };
}

const waiting = new Map<string, (reply: Reply) => void>();

function receive(data: unknown) {
  let reply = data;
  if (typeof data === 'string') {
    try {
      reply = JSON.parse(data);
    } catch {
      return;
    }
  }
  const id = (reply as Partial<Reply> | null)?.id;
  if (typeof id !== 'string') return;
  waiting.get(id)?.(reply as Reply);
  waiting.delete(id);
}

const answer = (message: Outgoing) =>
  'id' in message ? new Promise<Reply>((resolve) => waiting.set(message.id, resolve)) : Promise.resolve(undefined);

// platform-specific message transport (webview2, android messageport, or webkit)
const send: ((message: Outgoing) => Promise<Reply | undefined>) | null = (() => {
  if (!shell || typeof window === 'undefined') return null;
  const w = window as unknown as Engines;
  const webview = w.chrome?.webview;
  if (webview) {
    webview.addEventListener('message', (e) => receive(e.data));
    return (message) => {
      webview.postMessage(message);
      return answer(message);
    };
  }
  if (shell.platform === 'android') {
    // android injects a messageport after load; queue early messages until attached
    let port: MessagePort | null = null;
    const early: Outgoing[] = [];
    window.addEventListener('message', (e) => {
      if (port || e.data !== 'ebru-shell' || !e.ports[0]) return;
      port = e.ports[0];
      port.onmessage = (m) => receive(m.data);
      for (const message of early.splice(0)) port.postMessage(JSON.stringify(message));
    });
    return (message) => {
      if (port) port.postMessage(JSON.stringify(message));
      else early.push(message);
      return answer(message);
    };
  }
  const webkit = w.webkit?.messageHandlers?.ebru;
  if (webkit) return async (message) => ((await webkit.postMessage(message)) ?? undefined) as Reply | undefined;
  return null;
})();

let told = false;

// notify shell after two animation frames so splash hides on painted content
export function shellReady() {
  if (!send || told) return;
  told = true;
  requestAnimationFrame(() => requestAnimationFrame(() => void send({ type: 'ready' })));
}

// true when google sign-in should go through native shell
export const shellSignsIn = send !== null;

// run native google sign-in and exchange returned handoff code for a session
export async function signInThroughShell(lang: 'en' | 'ar'): Promise<boolean> {
  if (!send) throw new ApiError(503, 'auth_unavailable', 'Sign-in is temporarily unavailable.');
  const reply = await send({ type: 'google', id: crypto.randomUUID(), lang });
  if (!reply || reply.type === 'failed') {
    if (reply?.reason === 'cancelled') return false;
    if (reply?.reason === 'offline') throw new ApiError(0, 'offline', 'You seem to be offline.');
    // surface invite_only distinctly when google auth succeeded without an invite
    if (reply?.reason === 'invite_only') throw new ApiError(403, 'invite_only', '');
    throw new ApiError(401, 'sign_in_failed', '');
  }
  await api('/auth/handoff/open', 'POST', { code: reply.code }, false);
  return true;
}
