import { useT } from '../app/store.ts';
import { Button } from '../app/ui.tsx';
import { monitoring } from './monitor.ts';

/**
 * What people see when a screen breaks: what happened in plain words, a way back, and a way to tell us. The error has
 * already reached Sentry with the masked replay of the moments before it.
 */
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
