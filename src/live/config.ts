import { LINKS } from '../links.ts';

const env = import.meta.env;

export const PLATFORM_API = new URL((env.VITE_EBRU_API_ORIGIN as string | undefined) || LINKS.api).origin;

/** The backend's functions, one per domain. */
export const FUNCTIONS = { projects: 'projects', board: 'board', kalem: 'kalem', brief: 'brief' } as const;

/** A project has at most this many people (the backend refuses more). */
export const MAX_MEMBERS = 8;

/** Shows the public registration option when the server allows it. */
export const OPEN = env.VITE_EBRU_OPEN === 'true';
