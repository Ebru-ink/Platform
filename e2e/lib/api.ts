import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_URL, APP_URL, AUTH_DIR, SIM_URL, secret } from './env.ts';

/** The answer of a call, read as JSON when it has a body. */
export async function body<T = Record<string, unknown>>(res: APIResponse): Promise<T> {
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Fails with the call's own words, so a report says what the server answered. */
async function expectOk(res: APIResponse, what: string) {
  if (!res.ok()) throw new Error(`${what}: ${res.status()} ${(await res.text()).slice(0, 300)}`);
}

/** The stable code of a problem the API answered ({error: "code"} or {error: {code}}). */
export async function problemCode(res: APIResponse): Promise<string> {
  const data = await body<{ error?: string | { code?: string } } | null>(res).catch(() => null);
  const error = data?.error;
  return typeof error === 'string' ? error : (error?.code ?? '');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

//kalem answers one person at most six times a minute (AI_PER_MINUTE), so a test waits its turn the way a person would
const KALEM_PER_MINUTE = 5;
const kalemCalls = new Map<string, number[]>();

async function kalemTurn(email: string) {
  for (;;) {
    const now = Date.now();
    const recent = (kalemCalls.get(email) ?? []).filter((at) => now - at < 61_000);
    if (recent.length < KALEM_PER_MINUTE) {
      kalemCalls.set(email, [...recent, now]);
      return;
    }
    await sleep(recent[0] + 61_000 - now);
  }
}

//the calls kalem counts against a person: everything that asks a model, not reading an answer or marking it
const countsForKalem = (service: string, method: string, path: string) =>
  (service === 'kalem' && (method === 'POST' || method === 'PUT') && !path.startsWith('/runs/') && !path.startsWith('/answers/')) ||
  (service === 'brief' && method === 'POST');

export interface Letter {
  subject: string;
  text: string;
  at: string;
}

export interface Account {
  key: string;
  email: string;
  name: string;
  id: string;
  admin?: boolean;
}

/**
 * The run's own door into the API: it makes and removes test accounts and reads the letters the API kept for them
 * (no email is ever sent to a test address). Every call carries the run's key; without it these routes are not there.
 */
export class TestKit {
  private readonly ctx: APIRequestContext;

  private constructor(ctx: APIRequestContext) {
    this.ctx = ctx;
  }

  static async open(): Promise<TestKit> {
    return new TestKit(await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Authorization: 'Bearer ' + secret('EBRU_E2E_KEY') } }));
  }

  async makeUser(email: string, name: string, admin = false): Promise<{ id: string; email: string; labels: string[] }> {
    const res = await this.ctx.post('/v1/e2e/users', { data: { email, name, admin } });
    await expectOk(res, `make ${email}`);
    return body(res);
  }

  async users(): Promise<{ id: string; email: string; labels: string[] }[]> {
    const res = await this.ctx.get('/v1/e2e/users');
    await expectOk(res, 'list test accounts');
    return (await body<{ users: { id: string; email: string; labels: string[] }[] }>(res)).users;
  }

  async removeUser(id: string) {
    const res = await this.ctx.delete('/v1/e2e/users/' + id);
    if (res.status() !== 404) await expectOk(res, `remove ${id}`);
  }

  async letters(email: string): Promise<Letter[]> {
    const res = await this.ctx.get('/v1/e2e/mail', { params: { to: email } });
    await expectOk(res, `letters for ${email}`);
    return (await body<{ letters: Letter[] }>(res)).letters ?? [];
  }

  /** Waits for a letter to an address that came after `since` (and matches `about`), the way a person checks mail. */
  async letter(email: string, since: number, about?: RegExp, wait = 60_000): Promise<Letter> {
    const until = Date.now() + wait;
    for (;;) {
      const found = (await this.letters(email)).find((l) => Date.parse(l.at) >= since - 2_000 && (!about || about.test(l.subject + '\n' + l.text)));
      if (found) return found;
      if (Date.now() > until) throw new Error(`no letter for ${email} within ${wait / 1000}s`);
      await sleep(1_500);
    }
  }

  /** The sign-in code in the newest sign-in letter after `since` (an invitation in the same box never counts). */
  async code(email: string, since: number): Promise<string> {
    const letter = await this.letter(email, since, /sign-in code[\s\S]*\b\d{6}\b/i);
    return /\b(\d{6})\b/.exec(letter.text)![1];
  }

  dispose() {
    return this.ctx.dispose();
  }
}

/** A person signed in through the real API, with the cookies the web app would hold. */
export class Session {
  readonly ctx: APIRequestContext;
  readonly email: string;

  private constructor(ctx: APIRequestContext, email: string) {
    this.ctx = ctx;
    this.email = email;
  }

  /** Signs in with an emailed code, exactly like the sign-in page: ask for a code, read the letter, verify it. */
  static async signIn(kit: TestKit, email: string): Promise<Session> {
    const ctx = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: APP_URL } });
    for (let attempt = 0; ; attempt++) {
      const since = Date.now();
      const asked = await ctx.post('/v1/platform/auth/code', { data: { email } });
      await expectOk(asked, `code for ${email}`);
      try {
        const code = await kit.code(email, since);
        const verified = await ctx.post('/v1/platform/auth/verify', { data: { email, code } });
        await expectOk(verified, `verify ${email}`);
        return new Session(ctx, email);
      } catch (e) {
        //a second code within a minute is not sent: wait out the minute once, then try again
        if (attempt >= 1) throw e;
        await sleep(62_000);
      }
    }
  }

  /** A session from a saved sign-in (prepare saves one per test account). */
  static async saved(key: string): Promise<Session> {
    const accounts = readAccounts();
    const account = accounts.find((a) => a.key === key);
    if (!account) throw new Error(`no saved account ${key}: run prepare first`);
    const ctx = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: APP_URL }, storageState: statePath(key) });
    return new Session(ctx, account.email);
  }

  async save(key: string) {
    //written aside and moved into place, so a test reading it at that moment never sees half a file
    const aside = `${statePath(key)}.${process.pid}.tmp`;
    await this.ctx.storageState({ path: aside });
    renameSync(aside, statePath(key));
  }

  /** Swaps the sign-in for a fresh one, as the app does when its hour is up. */
  async refresh() {
    await expectOk(await this.call('POST', '/v1/platform/auth/refresh'), `refresh ${this.email}`);
  }

  call(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, data?: unknown, headers?: Record<string, string>, timeout?: number) {
    return this.ctx.fetch(path, { method, data, headers, timeout });
  }

  /** One of the domain services, as the web app calls it: /v1/platform/actions/<service><path>. */
  async action(service: 'projects' | 'board' | 'kalem' | 'brief', method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, data?: unknown, headers?: Record<string, string>, timeout?: number) {
    const paced = countsForKalem(service, method, path);
    for (let attempt = 0; ; attempt++) {
      if (paced) await kalemTurn(this.email);
      const res = await this.call(method, `/v1/platform/actions/${service}${path}`, data, headers, timeout);
      //"kalem needs a moment": another worker used this person's minute, so try again once it has passed
      if (paced && res.status() === 429 && attempt < 2 && (await problemCode(res)) === 'slow_down') {
        await sleep(61_000);
        continue;
      }
      return res;
    }
  }

  async json<T = Record<string, unknown>>(service: 'projects' | 'board' | 'kalem' | 'brief', method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, data?: unknown): Promise<T> {
    const res = await this.action(service, method, path, data);
    await expectOk(res, `${method} ${service}${path}`);
    return body<T>(res);
  }

  async account() {
    const res = await this.call('GET', '/v1/platform/auth/account');
    await expectOk(res, 'account');
    return body<{ $id: string; name: string; email: string; labels: string[]; prefs: { lang?: string; portrait?: number } }>(res);
  }

  /** Kalem answers this person through the simulator: realistic answers, every feature, no AI credit. */
  async useSimulatedKalem() {
    await this.json('kalem', 'PUT', '/me/ai', {
      baseUrl: SIM_URL + '/v1',
      key: secret('KALEMSIM_KEY'),
      models: { answer: 'ebru-sim/kalem', vision: 'ebru-sim/vision', effort: 'ebru-sim/effort' },
    });
  }

  dispose() {
    return this.ctx.dispose();
  }
}

export const statePath = (key: string) => join(AUTH_DIR, `${key}.json`);
const accountsPath = join(AUTH_DIR, 'accounts.json');

export function readAccounts(): Account[] {
  try {
    return JSON.parse(readFileSync(accountsPath, 'utf8')) as Account[];
  } catch {
    return [];
  }
}

export function writeAccounts(accounts: Account[]) {
  writeFileSync(accountsPath, JSON.stringify(accounts, null, 2));
}

export function account(key: string): Account {
  const found = readAccounts().find((a) => a.key === key);
  if (!found) throw new Error(`no saved account ${key}: run prepare first`);
  return found;
}

/** What prepare made for the whole run, beside the accounts. */
export interface RunSetup {
  outsideProject: string;
  /** Whether the api let this run make its admin test account (EBRU_E2E_ADMIN on the api). */
  admin: boolean;
}

/** Why the admin tests are skipped in a run without an admin account. */
export const NO_ADMIN = 'admin test accounts are off on the api (EBRU_E2E_ADMIN), so the admins’ page was not tested';

const runPath = join(AUTH_DIR, 'run.json');

export function writeRun(setup: RunSetup) {
  writeFileSync(runPath, JSON.stringify(setup, null, 2));
}

export function readRun(): RunSetup {
  return JSON.parse(readFileSync(runPath, 'utf8')) as RunSetup;
}
