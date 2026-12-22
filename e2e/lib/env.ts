import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const trim = (url: string) => url.replace(/\/+$/, '');

// target prod by default using isolated test accounts
export const APP_URL = trim(process.env.EBRU_PLATFORM_URL || 'https://app.ebru.ink');
export const SITE_URL = trim(process.env.EBRU_SITE_URL || 'https://ebru.ink');
export const API_URL = trim(process.env.EBRU_API_URL || 'https://api.ebru.ink');
export const SIM_URL = trim(process.env.EBRU_KALEMSIM_URL || 'https://ebru-kalem-sim.enzonic.dev');

// e2e-* addresses on this domain are captured by the api instead of emailed
export const TEST_DOMAIN = '7210533.xyz';

// per-run id to isolate parallel test data
export const RUN = (process.env.EBRU_RUN || Date.now().toString(36)).toLowerCase().replace(/[^a-z0-9]/g, '').slice(-8);

export function secret(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: add it to the pipeline's secrets`);
  return value;
}

const here = dirname(fileURLToPath(import.meta.url));

export const AUTH_DIR = join(here, '..', '.auth');
export const RESULTS_DIR = join(here, '..', 'results');
mkdirSync(AUTH_DIR, { recursive: true });
mkdirSync(RESULTS_DIR, { recursive: true });

export const tag = () => `${RUN}-${Math.random().toString(36).slice(2, 7)}`;

export const freshEmail = (who: string) => `e2e-${who}-${tag()}@${TEST_DOMAIN}`.toLowerCase().slice(0, 60);
