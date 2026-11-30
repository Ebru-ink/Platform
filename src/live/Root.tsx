import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { App } from '../app/App.tsx';
import { embedded } from '../app/embed.ts';
import { useApp } from '../app/store.ts';
import { Progress } from '../app/ui.tsx';
import { applyLang } from '../i18n/index.ts';
import { auth, readLanding, type User } from './auth.ts';
import { client } from './client.ts';
import { ApiError } from './errors.ts';
import { identify, inProject } from './monitor.ts';
import { AdminPage } from './screens/AdminPage.tsx';
import { Feedback } from './screens/Feedback.tsx';
import { NewProject } from './screens/NewProject.tsx';
import { ProjectScreen } from './screens/ProjectScreen.tsx';
import { Projects } from './screens/Projects.tsx';
import { Shell } from './screens/Shell.tsx';
import { UserSettings } from './screens/UserSettings.tsx';
import { Welcome } from './screens/Welcome.tsx';
import { goTo, readRoute, type Route } from './routes.ts';
import './screens/live.css';

/** Development only: the screens with made-up data (#/dev/<case>); the import disappears from production builds. */
const Preview = import.meta.env.DEV ? lazy(() => import('./dev/Preview.tsx')) : null;
const devCase = () => (Preview ? /^#\/dev\/([\w-]+)/.exec(location.hash)?.[1] : undefined);

type Session = { state: 'loading' } | { state: 'out'; problem?: ApiError; invited?: boolean } | { state: 'in'; user: User };

/**
 * The real app: sign-in, the person's projects, a project on the board, the settings, the admins' page. The sample
 * board needs no account. A board inside a slide (embedded) is always the sample.
 */
export function Root() {
  const [route, setRoute] = useState<Route>(readRoute);
  const [session, setSession] = useState<Session>({ state: 'loading' });
  const lang = useApp((s) => s.lang);
  const setLang = useApp((s) => s.setLang);

  // The sample board is written in English, so it is always shown left to right; the person's choice stays saved.
  const sample = embedded || route.name === 'demo';
  useEffect(() => {
    applyLang(sample ? 'en' : lang, !sample);
    // Appwrite writes its own emails (the sign-in code) in this language; ebru's Arabic template is kept as ar-eg.
    client.setLocale(lang === 'ar' ? 'ar-eg' : 'en');
  }, [lang, sample]);

  //sentry knows who and where by ID only, so an issue points at the right person and project
  const userId = session.state === 'in' ? session.user.$id : null;
  useEffect(() => identify(userId, lang), [userId, lang]);
  useEffect(() => inProject(route.name === 'project' ? route.id : null), [route]);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const refresh = useCallback(async () => {
    const user = await auth.current();
    if (user) {
      setSession({ state: 'in', user });
      const preferred = (user.prefs as { lang?: string }).lang;
      if (preferred === 'en' || preferred === 'ar') setLang(preferred);
    } else setSession((s) => ({ state: 'out', invited: s.state === 'out' ? s.invited : undefined }));
  }, [setLang]);

  // A sign-in link, an invitation email or the end of a Google sign-in lands here first; the URL is cleaned at once, so
  // a secret never stays in the address bar or the history.
  useEffect(() => {
    if (embedded) return;
    const url = new URL(location.href);
    const landing = readLanding(url);
    const invited = url.searchParams.has('invited');
    if (url.search || url.pathname !== '/') history.replaceState(null, '', `/${location.hash || '#/'}`);
    const failed = landing?.kind === 'failed' ? new ApiError(401, 'sign_in_failed', landing.reason) : undefined;
    auth
      .land(landing)
      .catch((e) => setSession({ state: 'out', problem: ApiError.from(e), invited }))
      .then(() => refresh())
      .then(() => setSession((s) => (s.state === 'out' ? { state: 'out', problem: failed ?? s.problem, invited } : s)))
      .catch(() => setSession({ state: 'out', invited }));
  }, [refresh]);

  const signOut = useCallback(async () => {
    await auth.signOut();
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
  if (embedded || route.name === 'demo') return <App />;
  if (session.state === 'loading') {
    return (
      <div className="app-boot" role="status">
        <Progress />
      </div>
    );
  }
  if (session.state === 'out') return <Welcome problem={session.problem} invited={session.invited} onSignedIn={refresh} />;

  const user = session.user;
  const out = () => void signOut();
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
