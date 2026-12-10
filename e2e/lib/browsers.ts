//runs the ui tests on browserstack: one device per free session (the plan's limit counts every run together), each
//device as its own student with a fresh sign-in, then one line per device. EBRU_DEVICES and EBRU_UI_SPECS narrow a
//rerun to the devices and files that did not pass. playwright connects to browserstack itself (tests/ui/ui.ts).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRun, Session } from './api.ts';
import { deviceAccount, pickDevices, type Device } from './devices.ts';
import { RESULTS_DIR, secret } from './env.ts';

const suite = process.env.EBRU_SUITE ?? 'pilot';
const devices = pickDevices(process.env.EBRU_DEVICES, suite);
const specs = (process.env.EBRU_UI_SPECS || (suite === 'pilot' ? 'tests/ui/signin.spec.ts tests/ui/project.spec.ts' : '')).split(/[\s,]+/).filter(Boolean);
//a device that has not finished in this time is stopped and reported, so one stuck phone cannot hold the run; a real
//phone starts a fresh session for every test, so it gets longer
const minutesFor = (d: Device) => (d.kind === 'android' ? 100 : 50);

async function freeSessions(): Promise<number> {
  const auth = Buffer.from(`${secret('BROWSERSTACK_USERNAME')}:${secret('BROWSERSTACK_ACCESS_KEY')}`).toString('base64');
  try {
    const res = await fetch('https://api.browserstack.com/automate/plan.json', { headers: { Authorization: `Basic ${auth}` } });
    if (!res.ok) throw new Error(`plan.json answered ${res.status}`);
    const plan = (await res.json()) as { automate_plan?: string; parallel_sessions_running?: number; parallel_sessions_max_allowed?: number; team_parallel_sessions_max_allowed?: number; queued_sessions?: number };
    const max = Math.min(plan.parallel_sessions_max_allowed ?? 1, plan.team_parallel_sessions_max_allowed ?? Infinity);
    const running = plan.parallel_sessions_running ?? 0;
    console.log(`browserstack ${plan.automate_plan ?? 'plan'}: ${running} of ${max} sessions in use, ${plan.queued_sessions ?? 0} queued`);
    return Math.max(1, max - running);
  } catch (e) {
    console.log(`${(e as Error).message}: one device at a time`);
    return 1;
  }
}

//one refresh at a time, so two devices never spend the same refresh token
let refreshing: Promise<void> = Promise.resolve();
function freshSignIns(keys: string[]) {
  const job = refreshing.then(async () => {
    for (const key of keys) {
      const session = await Session.saved(key);
      await session.refresh();
      await session.save(key);
      await session.dispose();
    }
  });
  refreshing = job.catch(() => {});
  return job;
}

function runDevice(d: Device): Promise<number | 'stopped'> {
  return new Promise((resolve) => {
    const env = { ...process.env, EBRU_DEVICE: d.key };
    const child = spawn(join('node_modules', '.bin', 'playwright'), ['test', '--config=playwright.ui.config.ts', ...specs], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const prefix = (chunk: Buffer) => chunk.toString().split('\n').filter((l) => l.trim()).map((l) => `[${d.key}] ${l}`).join('\n') + '\n';
    child.stdout.on('data', (c: Buffer) => process.stdout.write(prefix(c)));
    child.stderr.on('data', (c: Buffer) => process.stderr.write(prefix(c)));
    let stopped = false;
    const timer = setTimeout(() => {
      stopped = true;
      child.kill('SIGTERM');
    }, minutesFor(d) * 60_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(stopped ? 'stopped' : (code ?? 1));
    });
  });
}

interface Outcome {
  device: string;
  label: string;
  result: 'passed' | 'failed' | 'not started' | 'stopped';
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
  minutes: number;
}

function outcomeOf(d: Device, exit: number | 'stopped', started: number): Outcome {
  const report = join(RESULTS_DIR, `ui-${d.key}.json`);
  const stats = existsSync(report) ? (JSON.parse(readFileSync(report, 'utf8')) as { stats?: { expected: number; unexpected: number; flaky: number; skipped: number } }).stats : undefined;
  const ran = stats ? stats.expected + stats.unexpected + stats.flaky : 0;
  const result = exit === 'stopped' ? 'stopped' : ran === 0 ? 'not started' : stats!.unexpected > 0 || exit !== 0 ? 'failed' : 'passed';
  return {
    device: d.key,
    label: d.label,
    result,
    passed: stats?.expected ?? 0,
    failed: stats?.unexpected ?? 0,
    flaky: stats?.flaky ?? 0,
    skipped: stats?.skipped ?? 0,
    minutes: Math.round((Date.now() - started) / 6_000) / 10,
  };
}

const limit = Math.min(await freeSessions(), devices.length);
console.log(`ui tests on ${devices.length} devices, ${limit} at a time: ${devices.map((d) => d.key).join(', ')}`);
const queue = [...devices];
const outcomes: Outcome[] = [];
await Promise.all(
  Array.from({ length: limit }, async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      const started = Date.now();
      try {
        await freshSignIns([deviceAccount(d).key, ...(readRun().admin ? ['admin'] : [])]);
      } catch (e) {
        console.log(`[${d.key}] could not refresh its sign-in: ${(e as Error).message}`);
      }
      outcomes.push(outcomeOf(d, await runDevice(d), started));
    }
  }),
);

outcomes.sort((a, b) => devices.findIndex((d) => d.key === a.device) - devices.findIndex((d) => d.key === b.device));
writeFileSync(join(RESULTS_DIR, 'devices.json'), JSON.stringify(outcomes, null, 2));
console.log('\ndevice results');
for (const o of outcomes) console.log(`${o.result.padEnd(11)} ${o.label.padEnd(42)} passed ${o.passed}, failed ${o.failed}, flaky ${o.flaky}, ${o.minutes} min`);

//what each device waited for, from tests/ui/speed.spec.ts
const timingsFile = join(RESULTS_DIR, 'timings.jsonl');
if (existsSync(timingsFile)) {
  console.log('\nopening times (ms): first byte / page loaded / content shown');
  for (const line of readFileSync(timingsFile, 'utf8').split('\n').filter(Boolean)) {
    const t = JSON.parse(line) as { device: string; page: string; visit: string; firstByte: number; loaded: number; content: number; kilobytes: number };
    console.log(`${t.device.padEnd(14)} ${t.page.padEnd(17)} ${t.visit.padEnd(12)} ${String(t.firstByte).padStart(5)} / ${String(t.loaded).padStart(5)} / ${String(t.content).padStart(5)}   ${t.kilobytes} KB`);
  }
}
const again = outcomes.filter((o) => o.result !== 'passed').map((o) => o.device);
if (again.length) {
  console.log(`\nto run again only these: devices=${again.join(',')}`);
  process.exit(1);
}
