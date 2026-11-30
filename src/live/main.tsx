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

//errors from the very first frame are kept
startMonitoring();

/** The platform's page: the sample board, and the real projects behind sign-in. (src/app/main.tsx is the sample alone,
 * for the presentations' copies.) */
connect();

// The real app opens in the language this device used last, or the browser's, before anything is drawn.
if (!embedded) useApp.setState({ lang: startingLang() });

// The service worker (public/sw.js) caches the shell and the hashed assets; never in development or inside a frame.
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
