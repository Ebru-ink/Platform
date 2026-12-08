import { api } from './api.ts';
import { ApiError } from './errors.ts';

/**
 * ebru's own apps (Windows, Android, iOS, macOS) are this web app inside a native shell. The shell names itself at the
 * end of the user agent, "EbruApp/<version> (<platform>)", and talks with the page over its engine's message channel:
 * - the page says when its first screen is drawn, so the shell lifts its splash at that moment and not before;
 * - the page asks the shell for Google sign-in, which Google refuses inside embedded web views. The shell signs in the
 *   native way and answers with a one-minute code, which the page trades for its usual session.
 */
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

/** The shell this page runs in, or null in a browser. */
export const shell = detect();

type Outgoing = { type: 'ready' } | { type: 'google'; id: string };
type Reply = { id: string; type: 'handoff'; code: string } | { id: string; type: 'failed'; reason: 'cancelled' | 'failed' | 'offline' };

interface Engines {
  chrome?: { webview?: { postMessage(message: unknown): void; addEventListener(type: 'message', listener: (e: MessageEvent) => void): void } };
  ebruAndroid?: { postMessage(message: string): void; addEventListener?(type: 'message', listener: (e: MessageEvent) => void): void; onmessage?: ((e: MessageEvent) => void) | null };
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

/** The send function of the engine the shell set up: WebView2 on Windows, a web message listener on Android, WebKit. */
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
  const android = w.ebruAndroid;
  if (android) {
    if (android.addEventListener) android.addEventListener('message', (e) => receive(e.data));
    else android.onmessage = (e) => receive(e.data);
    return (message) => {
      android.postMessage(JSON.stringify(message));
      return answer(message);
    };
  }
  const webkit = w.webkit?.messageHandlers?.ebru;
  if (webkit) return async (message) => ((await webkit.postMessage(message)) ?? undefined) as Reply | undefined;
  return null;
})();

let told = false;

/** Tells the shell the first real screen is on, two frames after React drew it, so the splash never lifts on a blank page. */
export function shellReady() {
  if (!send || told) return;
  told = true;
  requestAnimationFrame(() => requestAnimationFrame(() => void send({ type: 'ready' })));
}

/** Whether Google sign-in goes through the shell. */
export const shellSignsIn = send !== null;

/**
 * Google sign-in inside the app: the shell runs the native sign-in and hands back a code that becomes this page's
 * session. Answers false when the person closed the sign-in themselves.
 */
export async function signInThroughShell(): Promise<boolean> {
  if (!send) throw new ApiError(503, 'auth_unavailable', 'Sign-in is temporarily unavailable.');
  const reply = await send({ type: 'google', id: crypto.randomUUID() });
  if (!reply || reply.type === 'failed') {
    if (reply?.reason === 'cancelled') return false;
    throw reply?.reason === 'offline' ? new ApiError(0, 'offline', 'You seem to be offline.') : new ApiError(401, 'sign_in_failed', '');
  }
  await api('/auth/handoff/open', 'POST', { code: reply.code }, false);
  return true;
}
