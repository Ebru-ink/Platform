import { useEffect, useMemo, useRef, useState } from 'react';
import { App } from '../../app/App.tsx';
import { ChromeContext, type Chrome, type Page } from '../../app/chrome.ts';
import { useApp, useT, VIEWS, type View } from '../../app/store.ts';
import { Button, Progress, Skeleton } from '../../app/ui.tsx';
import type { Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { LiveBoard } from '../board.ts';
import { ApiError } from '../errors.ts';
import { goTo } from '../routes.ts';
import { InviteBox } from './InviteBox.tsx';
import { KalemLive } from './KalemLive.tsx';
import { Me, MeEntries } from './Me.tsx';
import { ProjectSettings } from './ProjectSettings.tsx';
import { SkillsPage } from './SkillsPage.tsx';
import { TeamPage } from './TeamPage.tsx';

const isView = (p: Page): p is View => (VIEWS as string[]).includes(p);

/**
 * A real project. The board itself is the same one the sample uses; this screen opens the project, keeps it live, keeps
 * the open room in the address (so the back button and a reload keep the place), and adds what a real project needs
 * around it: the team page, the settings page, the person's menu, and Kalem.
 */
export function ProjectScreen({ project, page, user, onSignOut }: { project: string; page: Page; user: User; onSignOut: () => void }) {
  const t = useT();
  const [state, setState] = useState<'loading' | 'open' | 'missing' | 'forbidden' | 'failed'>('loading');
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const focus = useRef<string | undefined>(undefined);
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
        if (err.status === 401) return;
        if (err.status === 403 || err.code === 'forbidden') setState('forbidden');
        else if (err.status === 404 || err.code === 'not_found') setState('missing');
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
  }, [board, attempt]);

  // The room follows the address; a room opened from inside the board (a link on the dashboard) writes the address.
  useEffect(() => {
    if (isView(page) && useApp.getState().view !== page) useApp.setState({ view: page, open: null });
  }, [page, state]);
  useEffect(
    () =>
      useApp.subscribe((s, before) => {
        if (s.live && s.view !== before.view) goTo({ name: 'project', id: project, page: s.view });
      }),
    [project],
  );

  const Mine = useMemo(() => () => <Me user={user} onSignOut={onSignOut} />, [user, onSignOut]);
  const MineInMore = useMemo(() => ({ close }: { close: () => void }) => <MeEntries user={user} onSignOut={onSignOut} close={close} />, [user, onSignOut]);
  const Invite = useMemo(() => ({ compact }: { compact?: boolean }) => <InviteBox project={project} compact={compact} />, [project]);
  const chrome: Chrome = useMemo(
    () => ({
      page,
      focus: focus.current,
      open: (next: Page, what?: string) => {
        focus.current = what;
        goTo({ name: 'project', id: project, page: next });
      },
      KalemPanel: KalemLive,
      Me: Mine,
      MeMenu: MineInMore,
      Invite,
    }),
    [page, project, Mine, MineInMore, Invite],
  );
  // A focus request is for the page that opened with it, once.
  useEffect(() => {
    focus.current = undefined;
  }, [page]);

  if (state === 'loading') {
    return (
      <div className="app-loading" role="status" aria-label={t('live.loading')}>
        <Progress label={t('live.loading')} />
        <div className="app-loading-rail" />
        <div className="app-loading-main">
          <Skeleton h={34} w="38%" />
          <Skeleton h={16} w="22%" />
          <div className="app-loading-cards">
            <Skeleton h={180} r={22} />
            <Skeleton h={180} r={22} />
            <Skeleton h={180} r={22} />
          </div>
        </div>
      </div>
    );
  }
  if (state !== 'open') {
    return (
      <main className="page page-center">
        <div className="notice" role="alert">
          <h1>{state === 'missing' ? t('live.notFoundTitle') : state === 'forbidden' ? t('live.forbiddenTitle') : t('live.failedTitle')}</h1>
          <p>{state === 'missing' ? t('live.notFound') : state === 'forbidden' ? t('live.forbidden') : problem}</p>
          <div className="notice-act">
            {state === 'failed' && <Button onClick={() => setAttempt((n) => n + 1)}>{t('live.retry')}</Button>}
            <a className="btn btn-secondary" href="#/">
              <span className="btn-label">{t('live.back')}</span>
            </a>
          </div>
        </div>
      </main>
    );
  }
  const extra =
    page === 'team' ? <TeamPage project={project} user={user} /> : page === 'skills' ? <SkillsPage /> : page === 'settings' ? <ProjectSettings project={project} /> : undefined;
  return (
    <ChromeContext.Provider value={chrome}>
      <App page={extra} />
    </ChromeContext.Provider>
  );
}
