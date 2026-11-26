/**
 * Where the other parts of ebru live. Set VITE_SITE_URL (in .env.local, for example) to point at
 * another copy.
 */
const env = import.meta.env;

export const LINKS = {
  /** The website. */
  site: (env.VITE_SITE_URL as string | undefined) || 'https://ebru.ink/',
};
