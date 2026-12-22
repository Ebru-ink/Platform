import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { linksFor, linksInPages } from './src/links.ts';
import { policyFor, policyInPages } from './src/policy.ts';

const root = import.meta.dirname;

export default defineConfig(({ mode }) => {
  const links = linksFor(loadEnv(mode, root, 'VITE_'));
  // timestamp build id for sentry releases
  const build = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '.');
  return {
    define: { __EBRU_BUILD__: JSON.stringify(build) },
    // inject resolved link placeholders and csp headers
    plugins: [react(), linksInPages(links), policyInPages(policyFor(links))],
    // relative asset paths so dist works from any mount path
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
