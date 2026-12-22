import type { Links } from './links.ts';

// build-time csp meta tag generator (frame-ancestors is enforced in src/live/root.tsx).
// platform owns this file; sync copies via `npm run sync`.
// sentry eu ingest host
export const SENTRY_INGEST = 'https://o4512516857069568.ingest.de.sentry.io';
// rapidfile upload api and cdn hosts
export const RAPIDFILE_API = 'https://api.rapidfile.cc';
export const RAPIDFILE_CDN = 'https://cdn.rapidfile.cc';

export function policyFor(links: Links, options: { google?: boolean } = {}): string {
  const api = new URL(links.api);
  // allow google sign-in script, iframe, and styles when enabled
  const google = options.google ? ' https://accounts.google.com/gsi/' : '';
  return [
    "default-src 'self'",
    `script-src 'self'${google}`,
    // react relies on inline style attributes
    `style-src 'self' 'unsafe-inline'${google}`,
    `img-src 'self' data: blob: ${api.origin} ${RAPIDFILE_CDN}`,
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self' ${api.origin} wss://${api.host} ${RAPIDFILE_API} ${SENTRY_INGEST}${google}`,
    `frame-src 'self'${google}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    'upgrade-insecure-requests',
  ].join('; ');
}

// vite plugin injecting csp and referrer-policy meta tags on build
export const policyInPages = (policy: string) => ({
  name: 'ebru-policy',
  apply: 'build' as const,
  transformIndexHtml: (html: string) =>
    html.replace(/(<meta charset=[^>]*>)/i, `$1\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`),
});
