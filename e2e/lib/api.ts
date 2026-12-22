import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_URL, APP_URL, AUTH_DIR, SIM_URL, secret } from './env.ts';

// parse json response body, or null if empty
export async function body<T = Record<string, unknown>>(res: APIResponse): Promise<T> {
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

async function expectOk(res: APIResponse, what: string) {
  if (!res.ok()) throw new Error(`${what}: ${res.status()} ${(await res.text()).slice(0, 300)}`);
}

// extract api error code from response body
export async function problemCode(res: APIResponse): Promise<string> {
  const data = await body<{ error?: string | { code?: string } } | null>(res).catch(() => null);
  const error = data?.error;
  return typeof error === 'string' ? error : (error?.code ?? '');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// stay under the 6/min per-user ai rate limit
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

// endpoints that count toward the ai rate limit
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

// test harness client for managing e2e accounts and reading captured emails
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

  // poll captured mail for an email arriving after since
  async letter(email: string, since: number, about?: RegExp, wait = 60_000): Promise<Letter> {
    const until = Date.now() + wait;
    for (;;) {
      const found = (await this.letters(email)).find((l) => Date.parse(l.at) >= since - 2_000 && (!about || about.test(l.subject + '\n' + l.text)));
      if (found) return found;
      if (Date.now() > until) throw new Error(`no letter for ${email} within ${wait / 1000}s`);
      await sleep(1_500);
    }
  }

  // extract 6-digit login code from captured mail (ignoring invites)
  async code(email: string, since: number): Promise<string> {
    const letter = await this.letter(email, since, /sign-in code[\s\S]*\b\d{6}\b/i);
    return /\b(\d{6})\b/.exec(letter.text)![1];
  }

  dispose() {
    return this.ctx.dispose();
  }
}

// authenticated user session backed by api cookies
export class Session {
  readonly ctx: APIRequestContext;
  readonly email: string;

  private constructor(ctx: APIRequestContext, email: string) {
    this.ctx = ctx;
    this.email = email;
  }

  // sign in via email otp flow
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
        // otp cooldown is 1 min, wait and retry once
        if (attempt >= 1) throw e;
        await sleep(62_000);
      }
    }
  }

  // load a saved session created by prepare
  static async saved(key: string): Promise<Session> {
    const accounts = readAccounts();
    const account = accounts.find((a) => a.key === key);
    if (!account) throw new Error(`no saved account ${key}: run prepare first`);
    const ctx = await request.newContext({ baseURL: API_URL, extraHTTPHeaders: { Origin: APP_URL }, storageState: statePath(key) });
    return new Session(ctx, account.email);
  }

  async save(key: string) {
    // atomic write so concurrent readers never see a partial file
    const aside = `${statePath(key)}.${process.pid}.tmp`;
    await this.ctx.storageState({ path: aside });
    renameSync(aside, statePath(key));
  }

  async refresh() {
    await expectOk(await this.call('POST', '/v1/platform/auth/refresh'), `refresh ${this.email}`);
  }

  call(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, data?: unknown, headers?: Record<string, string>, timeout?: number) {
    return this.ctx.fetch(path, { method, data, headers, timeout });
  }

  // call a domain service action endpoint, respecting kalem rate limits
  async action(service: 'projects' | 'board' | 'kalem' | 'brief', method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, data?: unknown, headers?: Record<string, string>, timeout?: number) {
    const paced = countsForKalem(service, method, path);
    for (let attempt = 0; ; attempt++) {
      if (paced) await kalemTurn(this.email);
      const res = await this.call(method, `/v1/platform/actions/${service}${path}`, data, headers, timeout);
      // another worker hit this user's rate limit, wait and retry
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

  // point user's ai config at the kalem simulator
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

export interface RunSetup {
  outsideProject: string;
  // whether api allowed creating the e2e admin account
  admin: boolean;
}

export const NO_ADMIN = 'admin test accounts are off on the api (EBRU_E2E_ADMIN), so the admins’ page was not tested';

const runPath = join(AUTH_DIR, 'run.json');

export function writeRun(setup: RunSetup) {
  writeFileSync(runPath, JSON.stringify(setup, null, 2));
}

export function readRun(): RunSetup {
  return JSON.parse(readFileSync(runPath, 'utf8')) as RunSetup;
}
