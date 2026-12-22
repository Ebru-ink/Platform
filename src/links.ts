// canonical ebru urls derived from domain (override via vite_ebru_domain or per-service vite_*_url env vars).
// platform owns this file; run `npm run sync -- --write` in other repos after changes.
export const DOMAIN = 'ebru.ink';

// public appwrite project id for api.<domain>
const PROJECT = '6b0339c9003768c0ff10';

type Vars = Record<string, string | boolean | undefined>;

const pick = (vars: Vars, key: string) => {
  const value = vars[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};

// resolves all service urls from build env vars (also called by vite.config.ts)
export function linksFor(vars: Vars = {}) {
  const domain = pick(vars, 'VITE_EBRU_DOMAIN') || DOMAIN;
  const at = (sub?: string) => `https://${sub ? `${sub}.` : ''}${domain}/`;
  return {
    // marketing site
    site: pick(vars, 'VITE_SITE_URL') || at(),
    // main app
    app: pick(vars, 'VITE_APP_URL') || at('app'),
    // first-party api endpoint
    api: (pick(vars, 'VITE_API_URL') || pick(vars, 'VITE_EBRU_API_ORIGIN') || `${at('api')}v1`).replace(/\/$/, ''),
    // kalem showcase
    kalem: pick(vars, 'VITE_KALEM_URL') || at('kalem'),
    // slides site
    show: pick(vars, 'VITE_SHOW_URL') || at('show'),
  };
}

export type Links = ReturnType<typeof linksFor>;

const vars: Vars = import.meta.env ?? {};

export const LINKS: Links = linksFor(vars);

// appwrite backend config (overrideable for staging)
export const BACKEND = {
  endpoint: pick(vars, 'VITE_APPWRITE_ENDPOINT') || LINKS.api,
  project: pick(vars, 'VITE_APPWRITE_PROJECT') || PROJECT,
} as const;

// strips protocol and trailing slash for display
export const shown = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

// vite plugin replacing %link_*% placeholders in html
export const linksInPages = (links: Links) => ({
  name: 'ebru-links',
  transformIndexHtml: (html: string) =>
    html.replace(/%LINK_([A-Z]+)%/g, (all, key: string) => links[key.toLowerCase() as keyof Links] ?? all),
});
