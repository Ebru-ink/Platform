import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../brand/fonts.ts';
import '../brand/ebru.css';
import '../app/app.css';
import { connect, embedded } from '../app/embed.ts';
import { useApp } from '../app/store.ts';
import { startingLang } from '../i18n/index.ts';
import { Crash } from './Crash.tsx';
import { ErrorBoundary, startMonitoring } from './monitor.ts';
import { Root } from './Root.tsx';

// init sentry before first render
startMonitoring();

// entry point for full app (sample embed + live platform); src/app/main.tsx is sample-only
connect();

// restore saved or browser language before first render
if (!embedded) useApp.setState({ lang: startingLang() });

// register service worker in prod standalone builds only
if (import.meta.env.PROD && !embedded && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary fallback={({ resetError }) => <Crash onRetry={resetError} />}>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);
