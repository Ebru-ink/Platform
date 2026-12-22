// delete all test accounts via the app (multiple passes so members leave before sole owners)
// falls back to the e2e api delete endpoint for any leftovers
import { existsSync } from 'node:fs';
import { Session, TestKit, problemCode, readAccounts, statePath } from './api.ts';

const kit = await TestKit.open();
const saved = new Map(readAccounts().map((a) => [a.email, a.key]));
const sessions = new Map<string, Session>();

// reuse saved session or sign in once; cached across passes to avoid otp cooldown
async function sessionOf(email: string): Promise<Session> {
  const open = sessions.get(email);
  if (open) return open;
  const key = saved.get(email);
  let session: Session | undefined;
  if (key && existsSync(statePath(key))) {
    session = await Session.saved(key);
    const signedIn = async () => (await session!.call('GET', '/v1/platform/auth/account')).ok();
    if (!(await signedIn()) && !(await session.refresh().then(signedIn, () => false))) {
      await session.dispose();
      session = undefined;
    }
  }
  session ??= await Session.signIn(kit, email);
  sessions.set(email, session);
  return session;
}

let left = await kit.users();
console.log(`cleaning up ${left.length} test accounts`);
const report: { email: string; how: string }[] = [];

for (let round = 0; round < 4 && left.length > 0; round++) {
  const waiting: typeof left = [];
  for (const user of left) {
    try {
      const session = await sessionOf(user.email);
      // accounts with many solo projects take longer to cascade-delete
      const res = await session.action('projects', 'POST', '/me/delete', { confirm: user.email }, undefined, 120_000);
      if (res.ok()) {
        report.push({ email: user.email, how: 'deleted by the app' });
        sessions.delete(user.email);
        await session.dispose();
        continue;
      }
      const code = await problemCode(res);
      // retry next pass once other members are removed
      if (code !== 'last_owner') console.log(`${user.email}: ${res.status()} ${code}`);
      waiting.push(user);
    } catch (e) {
      console.log(`${user.email}: ${(e as Error).message}`);
      waiting.push(user);
    }
  }
  left = waiting;
}

for (const user of left) {
  try {
    await kit.removeUser(user.id);
    report.push({ email: user.email, how: 'removed by the test door; their projects need a look' });
  } catch (e) {
    report.push({ email: user.email, how: `could not be removed: ${(e as Error).message}` });
  }
}
for (const session of sessions.values()) await session.dispose();
const remaining = await kit.users();
await kit.dispose();
for (const r of report) console.log(`${r.email}: ${r.how}`);
if (remaining.length > 0) {
  console.error(`${remaining.length} test accounts are still there: ${remaining.map((u) => u.email).join(', ')}`);
  process.exit(1);
}
console.log('no test account is left');
