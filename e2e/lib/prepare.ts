// seed test accounts, sign them in once, configure kalem simulator, and save sessions
import { Session, TestKit, writeAccounts, writeRun, type Account, NO_ADMIN } from './api.ts';
import { deviceAccount, pickDevices } from './devices.ts';
import { TEST_DOMAIN } from './env.ts';

const suite = process.env.EBRU_SUITE ?? 'pilot';
const admin: Omit<Account, 'id'> = { key: 'admin', email: `e2e-admin@${TEST_DOMAIN}`, name: 'Mona Ibrahim', admin: true };
const team: Omit<Account, 'id'>[] = [
  { key: 'nour', email: `e2e-1@${TEST_DOMAIN}`, name: 'Nour Hassan' },
  { key: 'omar', email: `e2e-2@${TEST_DOMAIN}`, name: 'Omar Khaled' },
  { key: 'youssef', email: `e2e-3@${TEST_DOMAIN}`, name: 'Youssef Samir' },
  { key: 'laila', email: `e2e-4@${TEST_DOMAIN}`, name: 'Laila Adel' },
  // owns the unauthorized project fixture
  { key: 'outsider', email: `e2e-outsider@${TEST_DOMAIN}`, name: 'Hana Mostafa' },
];
// one account per device to isolate sessions and rate limits
const devices = suite === 'api' ? [] : pickDevices(process.env.EBRU_DEVICES, suite);

const kit = await TestKit.open();
// admin account creation requires ebru_e2e_admin on the api; skip admin tests if off
let withAdmin = true;
try {
  await kit.makeUser(admin.email, admin.name, true);
} catch (e) {
  if (!/admins_not_allowed/.test((e as Error).message)) throw e;
  withAdmin = false;
  console.log(NO_ADMIN);
}
const everyone: Omit<Account, 'id'>[] = [...(withAdmin ? [admin] : []), ...team, ...devices.map(deviceAccount)];

const ready: Account[] = [];
for (const [i, person] of everyone.entries()) {
  const made = await kit.makeUser(person.email, person.name, person.admin);
  const session = await Session.signIn(kit, person.email);
  // set portrait to bypass first-login onboarding
  const res = await session.call('PATCH', '/v1/platform/auth/account', { name: person.name, prefs: { lang: 'en', portrait: (i % 12) + 1 } });
  if (!res.ok()) throw new Error(`profile for ${person.email}: ${res.status()} ${await res.text()}`);
  await session.useSimulatedKalem();
  await session.save(person.key);
  ready.push({ ...person, id: made.id });
  await session.dispose();
  console.log(`ready: ${person.key} (${person.email})${person.admin ? ' admin' : ''}`);
}
writeAccounts(ready);
await kit.dispose();
console.log(`${ready.length} test accounts are signed in and answer through the kalem simulator`);

// shared inaccessible project for authz tests
const outsider = await Session.saved('outsider');
const outside = await outsider.json<{ project: { $id: string } }>('projects', 'POST', '/projects', {
  name: 'Not yours',
  starts: new Date().toISOString().slice(0, 10),
  deadline: new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10),
  timezone: 'Africa/Cairo',
  language: 'en',
  kalem: true,
});
writeRun({ outsideProject: outside.project.$id, admin: withAdmin });
await outsider.dispose();
