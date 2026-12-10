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

/** The send function of the engine the shell set up: WebView2 on Windows, a message port on Android, WebKit on Apple. */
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
    // Android hands each page its end of a message channel once the page has loaded; the platform delivers it only
    // to ebru's own origin. What the page says before then waits for it.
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
 * session. Answers false when the person closed the sign-in themselves. The page's language goes with it, so what the
 * shell shows in the browser after Google speaks it too.
 */
export async function signInThroughShell(lang: 'en' | 'ar'): Promise<boolean> {
  if (!send) throw new ApiError(503, 'auth_unavailable', 'Sign-in is temporarily unavailable.');
  const reply = await send({ type: 'google', id: crypto.randomUUID(), lang });
  if (!reply || reply.type === 'failed') {
    if (reply?.reason === 'cancelled') return false;
    if (reply?.reason === 'offline') throw new ApiError(0, 'offline', 'You seem to be offline.');
    //google signed the person in, but their email has no invitation yet: say that, not "did not finish"
    if (reply?.reason === 'invite_only') throw new ApiError(403, 'invite_only', '');
    throw new ApiError(401, 'sign_in_failed', '');
  }
  await api('/auth/handoff/open', 'POST', { code: reply.code }, false);
  return true;
}
