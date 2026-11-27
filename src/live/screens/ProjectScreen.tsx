import { useEffect, useMemo, useState } from 'react';
import { App } from '../../app/App.tsx';
import { ChromeContext, type Chrome } from '../../app/chrome.ts';
import { useApp, useT } from '../../app/store.ts';
import type { Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { LiveBoard } from '../board.ts';
import { ApiError } from '../errors.ts';
import { goTo } from '../routes.ts';
import { KalemLive } from './KalemLive.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { TeamDialog } from './TeamDialog.tsx';

/**
 * A real project on the board. The board itself is the same one the sample uses; this screen opens the project, keeps
 * it live, and adds what a real project needs around it: the way back, the team, the settings, and Kalem.
 */
export function ProjectScreen({ project, user }: { project: string; user: User }) {
  const t = useT();
  const [state, setState] = useState<'loading' | 'open' | 'missing' | 'failed'>('loading');
  const [problem, setProblem] = useState('');
  const [dialog, setDialog] = useState<'team' | 'settings' | null>(null);
  const board = useMemo(() => new LiveBoard(project, user.$id), [project, user.$id]);

  useEffect(() => {
    let gone = false;
    setState('loading');
    board
      .open()
      .then(() => !gone && setState('open'))
      .catch((e) => {
        if (gone) return;
        const err = ApiError.from(e);
        if (err.status === 404 || err.status === 401 || err.code === 'not_found') setState('missing');
        else {
          setProblem(err.key ? t(err.key as Key) : err.message);
          setState('failed');
        }
      });
    return () => {
      gone = true;
      board.close();
      useApp.getState().openDemo();
    };
    // t is read once for the message; reopening on a language change is not wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board]);

  const chrome: Chrome = useMemo(
    () => ({
      back: () => goTo({ name: 'projects' }),
      openTeam: () => setDialog('team'),
      openSettings: () => setDialog('settings'),
      KalemPanel: KalemLive,
    }),
    [],
  );

  if (state === 'loading') {
    return (
      <div className="lv-loading" role="status">
        <span className="lv-spin" aria-hidden="true" />
        <p>{t('live.loading')}</p>
      </div>
    );
  }
  if (state !== 'open') {
    return (
      <main className="lv-page lv-center">
        <p className="lv-problem" role="alert">
          {state === 'missing' ? t('live.notFound') : problem}
        </p>
        <a className="lv-button" href="#/">
          {t('live.back')}
        </a>
      </main>
    );
  }
  return (
    <ChromeContext.Provider value={chrome}>
      <App />
      {dialog === 'team' && <TeamDialog project={project} userId={user.$id} onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog project={project} onClose={() => setDialog(null)} />}
    </ChromeContext.Provider>
  );
}
