import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { App } from '../app/App.tsx';
import { embedded } from '../app/embed.ts';
import { useApp, useT } from '../app/store.ts';
import { Progress } from '../app/ui.tsx';
import { applyLang } from '../i18n/index.ts';
import { auth, readLanding, type User } from './auth.ts';
import { ApiError } from './errors.ts';
import { identify, inProject } from './monitor.ts';
import { AdminPage } from './screens/AdminPage.tsx';
import { Feedback } from './screens/Feedback.tsx';
import { NewProject } from './screens/NewProject.tsx';
import { Introduce } from './screens/People.tsx';
import { ProjectScreen } from './screens/ProjectScreen.tsx';
import { Projects } from './screens/Projects.tsx';
import { Shell } from './screens/Shell.tsx';
import { UserSettings } from './screens/UserSettings.tsx';
import { Welcome } from './screens/Welcome.tsx';
import { goTo, readRoute, type Route } from './routes.ts';
import { shellReady } from './shell.ts';
import './screens/live.css';

/** Development only: the screens with made-up data (#/dev/<case>); the import disappears from production builds. */
const Preview = import.meta.env.DEV ? lazy(() => import('./dev/Preview.tsx')) : null;
const devCase = () => (Preview ? /^#\/dev\/([\w-]+)/.exec(location.hash)?.[1] : undefined);

type Session = { state: 'loading' } | { state: 'out'; problem?: ApiError; invited?: boolean } | { state: 'in'; user: User };

/**
 * The real app: sign-in, the person's projects, a project on the board, the settings, the admins' page. A board inside
 * a slide (embedded) is the presentation's sample and needs no account.
 */
export function Root() {
  const t = useT();
  const [route, setRoute] = useState<Route>(readRoute);
  const [session, setSession] = useState<Session>({ state: 'loading' });
  const lang = useApp((s) => s.lang);
  const setLang = useApp((s) => s.setLang);

  // The sample board is written in English, so it is always shown left to right; the person's choice stays saved.
  const sample = embedded;
  useEffect(() => {
    applyLang(sample ? 'en' : lang, !sample);
  }, [lang, sample]);

  // Inside ebru's own app, the app's splash gives way as soon as this page draws its first frame (its own loader
  // included): from then on the page shows how its loading goes, so a slow sign-in check never reads as ebru being
  // slow to open.
  useEffect(() => shellReady(), []);

  //sentry knows who and where by ID only, so an issue points at the right person and project
  const userId = session.state === 'in' ? session.user.$id : null;
  useEffect(() => identify(userId, lang), [userId, lang]);
  useEffect(() => inProject(route.name === 'project' ? route.id : null), [route]);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    const onExpired = () => setSession({ state: 'out', problem: new ApiError(401, 'session_expired', '') });
    window.addEventListener('hashchange', onHash);
    window.addEventListener('ebru:session-expired', onExpired);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('ebru:session-expired', onExpired);
    };
  }, []);

  const refresh = useCallback(async () => {
    const user = await auth.current();
    if (user) {
      setSession({ state: 'in', user });
      const preferred = (user.prefs as { lang?: string }).lang;
      if (preferred === 'en' || preferred === 'ar') setLang(preferred);
    } else setSession((s) => ({ state: 'out', invited: s.state === 'out' ? s.invited : undefined }));
  }, [setLang]);

  // Clean up the sign-in or invitation landing before showing the app.
  useEffect(() => {
    if (embedded) return;
    const url = new URL(location.href);
    const landing = readLanding(url);
    const invited = url.searchParams.has('invited');
    if (url.search || url.pathname !== '/') history.replaceState(null, '', `/${location.hash || '#/'}`);
    //google proved the email but it has no invitation yet (or is linked to another google account): say that, not "did not finish"
    const named = landing?.kind === 'failed' && (landing.reason === 'invite_only' || landing.reason === 'google_account_mismatch');
    const failed = landing?.kind !== 'failed' ? undefined : named ? new ApiError(403, landing.reason, '') : new ApiError(401, 'sign_in_failed', landing.reason);
    refresh()
      .then(() => setSession((s) => (s.state === 'out' ? { state: 'out', problem: failed ?? s.problem, invited } : s)))
      .catch((e) => setSession({ state: 'out', problem: ApiError.from(e), invited }));
  }, [refresh]);

  const signOut = useCallback(async () => {
    try {
      await auth.signOut();
    } catch (e) {
      setSession({ state: 'out', problem: ApiError.from(e) });
      return;
    }
    setSession({ state: 'out' });
    goTo({ name: 'projects' });
  }, []);

  const dev = devCase();
  if (Preview && dev) {
    return (
      <Suspense fallback={null}>
        <Preview which={dev} />
      </Suspense>
    );
  }
  if (embedded) return <App />;
  if (session.state === 'loading') {
    return (
      <div className="app-boot">
        <Progress label={t('live.loading')} size="page" />
      </div>
    );
  }
  if (session.state === 'out') return <Welcome problem={session.problem} invited={session.invited} onSignedIn={refresh} />;

  const user = session.user;
  const out = () => void signOut();
  // a first sign-in asks what the team should call them and which picture is theirs: ebru never picks one for them
  if (user.prefs.portrait === undefined && route.name !== 'settings') {
    return (
      <Shell user={user} place="projects" onSignOut={out}>
        <Introduce user={user} onDone={refresh} />
      </Shell>
    );
  }
  switch (route.name) {
    case 'project':
      return <ProjectScreen key={route.id} project={route.id} page={route.page} user={user} onSignOut={out} />;
    case 'new':
      return (
        <Shell user={user} place="projects" onSignOut={out}>
          <NewProject />
        </Shell>
      );
    case 'settings':
      return (
        <Shell user={user} place="settings" onSignOut={out}>
          <UserSettings user={user} onChanged={refresh} />
        </Shell>
      );
    case 'feedback':
      return (
        <Shell user={user} place="settings" onSignOut={out}>
          <Feedback />
        </Shell>
      );
    case 'admin':
      return (
        <Shell user={user} place="admin" onSignOut={out}>
          <AdminPage user={user} />
        </Shell>
      );
    default:
      return (
        <Shell user={user} place="projects" onSignOut={out}>
          <Projects />
        </Shell>
      );
  }
}
