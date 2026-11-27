import { BACKEND, LINKS } from '../links.ts';

/**
 * Where the live board finds Appwrite (at api.<domain>, see links.ts). None of this is secret: a web app always ships
 * its project id and its Google client id.
 */
const env = import.meta.env;

export const APPWRITE = {
  endpoint: BACKEND.endpoint,
  project: BACKEND.project,
  database: 'ebru',
  bucket: 'evidence',
};

/** The backend's functions, one per domain. */
export const FUNCTIONS = { projects: 'projects', board: 'board', kalem: 'kalem', brief: 'brief' } as const;

/** Where people land after a sign-in link or Google: this copy of the app, wherever it runs. */
export const HERE = location.origin;

/** Where an emailed invitation opens: the real app, even when a local copy sent it. */
export const INVITE_URL = LINKS.app.replace(/\/$/, '');

/**
 * The Google "Web application" client that Appwrite accepts ID tokens for (Auth → Google → Native sign-in). Google
 * shows its account picker for it on app.<domain>, which must be one of the client's authorised JavaScript origins.
 */
export const GOOGLE_CLIENT_ID =
  (env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '894773488253-4qakbomr4oqagou6pnlejqa1jml99f5e.apps.googleusercontent.com';

/** A project has at most this many people (the backend refuses more). */
export const MAX_MEMBERS = 8;

/**
 * Whether anyone may make an account. While false, ebru is invite-only: the ebru team invites people from the admin
 * page, and Appwrite's users limit (Auth → Security) stops anyone else from signing up. To open ebru, lift that limit
 * and build with VITE_EBRU_OPEN=true; the app then stops saying it is invite-only.
 */
export const OPEN = env.VITE_EBRU_OPEN === 'true';
