//measures the api under a steady crowd of students with the board open: polling for changes, loading the board,
//adding and editing tasks and asking kalem (through the simulator), rising step by step to the peak and back.
//it stops early if more than a fifth of recent calls fail, so a struggling server is never pushed further.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session, TestKit, readAccounts, writeAccounts, type Account } from './api.ts';
import { API_URL, APP_URL, RESULTS_DIR, TEST_DOMAIN, tag } from './env.ts';

const PEOPLE = Number(process.env.EBRU_LOAD_ACCOUNTS ?? 10);
//[people at once, seconds]: a gentle climb, a plateau at the peak, and a cool-down. EBRU_LOAD_STAGES ("[[3,20]]") runs
//a short check of the test itself before the real run
const STAGES: [number, number][] = process.env.EBRU_LOAD_STAGES
  ? (JSON.parse(process.env.EBRU_LOAD_STAGES) as [number, number][])
  : [
      [5, 60],
      [15, 60],
      [30, 60],
      [40, 90],
      [10, 30],
    ];
const names = ['Amira Zaki', 'Bassem Ali', 'Farida Nasser', 'Hazem Reda', 'Ingy Samir', 'Khaled Fawzy', 'Lamia Osman', 'Marwan Said', 'Nada Kamel', 'Ramy Hosny'];

interface Person {
  email: string;
  cookie: string;
  project: string;
  member: string;
  kalem: number[];
}
interface Sample {
  op: string;
  ms: number;
  status: number;
  stage: number;
}

const samples: Sample[] = [];
let stage = -1;
let stopped = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const query = (method: string, attribute?: string, values?: unknown[]) => JSON.stringify({ method, attribute, values });

type Answer = { $id?: string; version?: number } | null;

async function call(who: Person, op: string, method: string, path: string, data?: unknown): Promise<{ status: number; json: Answer }> {
  const started = performance.now();
  let status = 0;
  let json: Answer = null;
  try {
    const res = await fetch(API_URL + path, {
      method,
      headers: { Origin: APP_URL, Cookie: who.cookie, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    status = res.status;
    const text = await res.text();
    json = text ? JSON.parse(text) : null;
  } catch {
    status = 0;
  }
  if (stage >= 0) samples.push({ op, ms: performance.now() - started, status, stage });
  return { status, json };
}

//the seven reads the app makes at once when the board changes; the whole load is timed as well as each read
async function board(who: Person) {
  const of = query('equal', 'project', [who.project]);
  const rows = (table: string, ...more: string[]) =>
    call(who, 'board read', 'GET', `/v1/platform/rows/${table}?` + new URLSearchParams([of, ...more, query('limit', undefined, [500])].map((q) => ['queries[]', q])));
  const started = performance.now();
  const all = await Promise.all([
    call(who, 'board read', 'GET', `/v1/platform/rows/projects/${who.project}`),
    rows('tasks', query('equal', 'removed', [false])),
    rows('evidence', query('equal', 'removed', [false])),
    rows('decisions', query('equal', 'removed', [false])),
    rows('rubrics', query('equal', 'active', [true])),
    rows('moves', query('equal', 'status', ['open'])),
    rows('briefs', query('orderDesc', 'day'), query('limit', undefined, [2])),
  ]);
  const worst = all.reduce((w, r) => (r.status === 0 || r.status >= 400 ? r.status : w), 200);
  if (stage >= 0) samples.push({ op: 'whole board', ms: performance.now() - started, status: worst, stage });
}

async function signedIn(kit: TestKit, i: number): Promise<{ person: Person; account: Account }> {
  const email = `e2e-load-${i + 1}@${TEST_DOMAIN}`;
  const made = await kit.makeUser(email, names[i % names.length]);
  const session = await Session.signIn(kit, email);
  await session.call('PATCH', '/v1/platform/auth/account', { prefs: { lang: 'en', portrait: (i % 12) + 1 } });
  await session.useSimulatedKalem();
  const key = `load-${i + 1}`;
  await session.save(key);
  const state = await session.ctx.storageState();
  const cookie = state.cookies.filter((c) => c.name === '__Secure-ebru-access').map((c) => `${c.name}=${c.value}`).join('; ');
  const { project, member } = await session.json<{ project: { $id: string }; member: { $id: string } }>('projects', 'POST', '/projects', {
    name: `Load ${tag()}`,
    course: 'Technical English II',
    description: 'A project for measuring the API under load.',
    starts: new Date().toISOString().slice(0, 10),
    deadline: new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10),
    timezone: 'Africa/Cairo',
    language: 'en',
    kalem: true,
  });
  await session.dispose();
  return { person: { email, cookie, project: project.$id, member: member.$id, kalem: [] }, account: { key, email, name: names[i % names.length], id: made.id } };
}

//one student with the board open: mostly checking for changes, sometimes loading it all, editing their own tasks
async function student(n: number, who: Person) {
  const mine: { id: string; version: number }[] = [];
  const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  while (!stopped && stage < STAGES.length) {
    if (stage < 0 || n >= STAGES[stage][0]) {
      await sleep(500);
      continue;
    }
    const roll = Math.random();
    if (mine.length < 2 || roll < 0.05) {
      const made = await call(who, 'add task', 'POST', '/v1/platform/actions/board/tasks', { project: who.project, title: `Load task ${n}-${mine.length + 1}`, points: 2, pointsBy: 'team', owners: [{ member: who.member }], due });
      if (made.status < 300 && made.json?.$id) mine.push({ id: made.json.$id, version: made.json.version ?? 1 });
    } else if (roll < 0.15) {
      const task = mine[Math.floor(Math.random() * mine.length)];
      //progress is a share of the work, from 0 to 1
      const edited = await call(who, 'edit task', 'PATCH', `/v1/platform/actions/board/tasks/${task.id}`, { version: task.version, progress: Math.round(Math.random() * 90 + 5) / 100 });
      if (edited.status < 300 && edited.json?.version) task.version = edited.json.version;
    } else if (roll < 0.3) {
      await board(who);
    } else if (roll < 0.4) {
      await call(who, 'account', 'GET', '/v1/platform/auth/account');
    } else if (roll < 0.44) {
      //the api's own check of the database: one hop inside, measured against health below
      await call(who, 'ready', 'GET', '/readyz');
    } else if (roll < 0.47) {
      //the api alone, nothing behind it: the network between this machine and the api
      await call(who, 'health', 'GET', '/healthz');
    } else if (roll < 0.5 && who.kalem.filter((at) => Date.now() - at < 61_000).length < 4) {
      //kalem answers a person six times a minute at most; the crowd stays under it
      who.kalem.push(Date.now());
      await call(who, 'kalem fill', 'POST', '/v1/platform/actions/kalem/fill', { form: 'task', project: who.project, values: { title: '', notes: '' }, field: 'notes', text: `Write the methods section by ${due}`, files: [], lang: 'en' });
    } else {
      await call(who, 'revision', 'GET', `/v1/platform/projects/${who.project}/revision`);
    }
    await sleep(750 + Math.random() * 750);
  }
}

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : 0);
function summarise(list: Sample[], seconds: number) {
  const ms = list.map((s) => s.ms).sort((a, b) => a - b);
  const failed = list.filter((s) => s.status === 0 || s.status >= 500 || s.status === 429).length;
  const refused = list.filter((s) => s.status >= 400 && s.status < 500 && s.status !== 429).length;
  return {
    calls: list.length,
    perSecond: Math.round((list.length / seconds) * 10) / 10,
    failed,
    refused,
    p50: Math.round(pct(ms, 50)),
    p90: Math.round(pct(ms, 90)),
    p95: Math.round(pct(ms, 95)),
    p99: Math.round(pct(ms, 99)),
    max: Math.round(ms.at(-1) ?? 0),
  };
}

const kit = await TestKit.open();
console.log(`signing in ${PEOPLE} students for the load test`);
const people: Person[] = [];
const accounts = readAccounts();
for (let i = 0; i < PEOPLE; i++) {
  const { person, account } = await signedIn(kit, i);
  people.push(person);
  accounts.push(account);
}
writeAccounts(accounts);
await kit.dispose();

const peak = Math.max(...STAGES.map(([n]) => n));
const crowd = Array.from({ length: peak }, (_, n) => student(n, people[n % people.length]));
const watchdog = setInterval(() => {
  const recent = samples.slice(-60);
  const bad = recent.filter((s) => s.status === 0 || s.status >= 500).length;
  if (recent.length >= 60 && bad / recent.length > 0.2) stopped = `stopped early: ${bad} of the last ${recent.length} calls failed`;
}, 2_000);
for (let i = 0; i < STAGES.length && !stopped; i++) {
  stage = i;
  console.log(`stage ${i + 1}: ${STAGES[i][0]} students for ${STAGES[i][1]} s`);
  const until = Date.now() + STAGES[i][1] * 1000;
  while (Date.now() < until && !stopped) await sleep(250);
}
stage = STAGES.length;
await Promise.all(crowd);
clearInterval(watchdog);

const total = STAGES.reduce((s, [, sec]) => s + sec, 0);
const ops = [...new Set(samples.map((s) => s.op))];
const byOp = Object.fromEntries(ops.map((op) => [op, summarise(samples.filter((s) => s.op === op), total)]));
const byStage = STAGES.map(([n, sec], i) => ({ people: n, seconds: sec, ...summarise(samples.filter((s) => s.stage === i), sec) }));
const statuses = Object.fromEntries([...new Set(samples.map((s) => s.status))].map((st) => [st, samples.filter((s) => s.status === st).length]));
const report = { at: new Date().toISOString(), api: API_URL, people: PEOPLE, stages: STAGES, stopped, overall: summarise(samples, total), byStage, byOp, statuses };
writeFileSync(join(RESULTS_DIR, 'load.json'), JSON.stringify(report, null, 2));

console.log('\nby stage (ms)');
for (const s of byStage) console.log(`${String(s.people).padStart(3)} people  ${String(s.perSecond).padStart(6)} calls/s  p50 ${s.p50}  p90 ${s.p90}  p95 ${s.p95}  p99 ${s.p99}  max ${s.max}  failed ${s.failed}  refused ${s.refused}`);
console.log('\nby call (ms)');
for (const [op, s] of Object.entries(byOp)) console.log(`${op.padEnd(12)} ${String(s.calls).padStart(6)} calls  p50 ${s.p50}  p90 ${s.p90}  p95 ${s.p95}  p99 ${s.p99}  max ${s.max}  failed ${s.failed}  refused ${s.refused}`);
console.log(`\nstatuses ${JSON.stringify(statuses)}`);
if (stopped) {
  console.log(stopped);
  process.exit(1);
}
