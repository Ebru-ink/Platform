import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const trim = (url: string) => url.replace(/\/+$/, '');

/** Where the run tests: production by default (the owner's choice, 2026-12-09), with test accounts only. */
export const APP_URL = trim(process.env.EBRU_PLATFORM_URL || 'https://app.ebru.ink');
export const SITE_URL = trim(process.env.EBRU_SITE_URL || 'https://ebru.ink');
export const API_URL = trim(process.env.EBRU_API_URL || 'https://api.ebru.ink');
export const SIM_URL = trim(process.env.EBRU_KALEMSIM_URL || 'https://ebru-kalem-sim.enzonic.dev');

/** Test addresses are e2e-<name>@ this domain: the API keeps their letters instead of sending them. */
export const TEST_DOMAIN = '7210533.xyz';

/** One run's mark, in every name it makes, so parallel devices never meet each other's work. */
export const RUN = (process.env.EBRU_RUN || Date.now().toString(36)).toLowerCase().replace(/[^a-z0-9]/g, '').slice(-8);

/** A secret the run needs; it fails at once, by name, when CI does not give it. */
export function secret(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: add it to the pipeline's secrets`);
  return value;
}

const here = dirname(fileURLToPath(import.meta.url));

/** The folder where prepare keeps the test accounts' sessions for the tests to reuse. */
export const AUTH_DIR = join(here, '..', '.auth');
export const RESULTS_DIR = join(here, '..', 'results');
mkdirSync(AUTH_DIR, { recursive: true });
mkdirSync(RESULTS_DIR, { recursive: true });

/** A short random tag for one test's names. */
export const tag = () => `${RUN}-${Math.random().toString(36).slice(2, 7)}`;

/** A test address that is new to this run. */
export const freshEmail = (who: string) => `e2e-${who}-${tag()}@${TEST_DOMAIN}`.toLowerCase().slice(0, 60);
