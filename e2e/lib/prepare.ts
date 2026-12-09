//prepares a run: each test account signs in once through the emailed code (read from the test mailbox), gets a name,
//a picture and english, and answers through the kalem simulator; the saved sessions spare the tests a sign-in each
import { Session, TestKit, writeAccounts, type Account } from './api.ts';
import { deviceAccount, pickDevices } from './devices.ts';
import { TEST_DOMAIN } from './env.ts';

const suite = process.env.EBRU_SUITE ?? 'pilot';
const team: Omit<Account, 'id'>[] = [
  { key: 'admin', email: `e2e-admin@${TEST_DOMAIN}`, name: 'Mona Ibrahim', admin: true },
  { key: 'nour', email: `e2e-1@${TEST_DOMAIN}`, name: 'Nour Hassan' },
  { key: 'omar', email: `e2e-2@${TEST_DOMAIN}`, name: 'Omar Khaled' },
  { key: 'youssef', email: `e2e-3@${TEST_DOMAIN}`, name: 'Youssef Samir' },
  { key: 'laila', email: `e2e-4@${TEST_DOMAIN}`, name: 'Laila Adel' },
];
//every device is its own student, so no two browsers ever share a sign-in or a person's kalem minute
const devices = suite === 'api' ? [] : pickDevices(process.env.EBRU_DEVICES, suite);
const everyone: Omit<Account, 'id'>[] = [...team, ...devices.map(deviceAccount)];

const kit = await TestKit.open();
const ready: Account[] = [];
for (const [i, person] of everyone.entries()) {
  const made = await kit.makeUser(person.email, person.name, person.admin);
  const session = await Session.signIn(kit, person.email);
  //a picture of their own, so the first-sign-in page does not stand in front of every test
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
