import { LINKS } from '../links.ts';

const env = import.meta.env;

export const PLATFORM_API = new URL((env.VITE_EBRU_API_ORIGIN as string | undefined) || LINKS.api).origin;

// backend function ids by domain
export const FUNCTIONS = { projects: 'projects', board: 'board', kalem: 'kalem', brief: 'brief' } as const;

// max members per project (enforced by backend)
export const MAX_MEMBERS = 8;

// enable public signup ui when allowed by env
export const OPEN = env.VITE_EBRU_OPEN === 'true';
