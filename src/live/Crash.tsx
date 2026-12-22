import { useT } from '../app/store.ts';
import { Button } from '../app/ui.tsx';
import { monitoring } from './monitor.ts';

// fallback ui when an error boundary catches a crash (already reported to sentry)
export function Crash({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <main className="notice-page" role="alert">
      <div className="notice">
        <span className="empty-drop" aria-hidden="true" />
        <h1>{t('crash.title')}</h1>
        <p>{t('crash.line')}</p>
        <div className="notice-act">
          <Button onClick={onRetry}>{t('crash.retry')}</Button>
          <Button tone="secondary" onClick={() => location.reload()}>
            {t('crash.reload')}
          </Button>
          {monitoring && (
            <Button
              tone="ghost"
              onClick={() => {
                location.hash = '#/feedback';
                onRetry();
              }}
            >
              {t('crash.tell')}
            </Button>
          )}
        </div>
      </div>
    </main>
  );
}
