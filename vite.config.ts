import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { linksFor, linksInPages } from './src/links.ts';
import { policyFor, policyInPages } from './src/policy.ts';

const root = import.meta.dirname;

export default defineConfig(({ mode }) => {
  const links = linksFor(loadEnv(mode, root, 'VITE_'));
  // each build is its own Sentry release, so a new error points at the deployment that brought it
  const build = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '.');
  return {
    define: { __EBRU_BUILD__: JSON.stringify(build) },
    // %LINK_SITE%, %LINK_APP%… in the pages become the addresses in src/links.ts; production pages carry the security policy.
    plugins: [react(), linksInPages(links), policyInPages(policyFor(links))],
    // Relative asset URLs, so the built folder can be served from any path or opened from a USB stick.
    base: './',
    server: { port: 5174 },
    preview: { port: 4173 },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1500,
      rolldownOptions: {
        input: {
          app: resolve(root, 'index.html'),
        },
      },
    },
  };
});
