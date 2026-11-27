import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { App } from '../app/App.tsx';
import { embedded } from '../app/embed.ts';
import { useApp } from '../app/store.ts';
import { applyLang } from '../i18n/index.ts';
import { auth, readLanding, type User } from './auth.ts';
import { ApiError } from './errors.ts';
import { Admin } from './screens/Admin.tsx';
import { ProjectScreen } from './screens/ProjectScreen.tsx';
import { Projects } from './screens/Projects.tsx';
import { Welcome } from './screens/Welcome.tsx';
import { goTo, readRoute, type Route } from './routes.ts';
import './screens/live.css';

/** Development only: the screens with made-up data (#/dev/<case>); the import disappears from production builds. */
const Preview = import.meta.env.DEV ? lazy(() => import('./dev/Preview.tsx')) : null;
const devCase = () => (Preview ? /^#\/dev\/([\w-]+)/.exec(location.hash)?.[1] : undefined);

type Session = { state: 'loading' } | { state: 'out'; problem?: ApiError } | { state: 'in'; user: User };

/**
 * The real app: sign-in, the person's projects, a project on the board, the invitations page. The sample board needs no
 * account. A board inside a slide (embedded) is always the sample.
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
  }, [lang, sample]);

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
    } else setSession({ state: 'out' });
  }, [setLang]);

  // A sign-in link, an invitation or the end of a Google redirect lands here first; the URL is cleaned at once, so a
  // secret never stays in the address bar or the history.
  useEffect(() => {
    if (embedded) return;
    const url = new URL(location.href);
    const landing = readLanding(url);
    const invitedTo = landing?.kind === 'invite' ? landing.teamId : null;
    if (url.search || url.pathname !== '/') history.replaceState(null, '', `/${invitedTo ? `#/p/${invitedTo}` : location.hash || '#/'}`);
    if (invitedTo) setRoute({ name: 'project', id: invitedTo });
    const failed = landing?.kind === 'failed' ? new ApiError(401, 'sign_in_failed', landing.reason) : undefined;
    auth
      .land(landing)
      .catch((e) => setSession({ state: 'out', problem: ApiError.from(e) }))
      .then(() => refresh())
      .then(() => failed && setSession((s) => (s.state === 'out' ? { state: 'out', problem: failed } : s)))
      .catch(() => setSession({ state: 'out' }));
  }, [refresh]);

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
      <div className="lv-loading" role="status">
        <span className="lv-spin" aria-hidden="true" />
      </div>
    );
  }
  if (session.state === 'out') return <Welcome problem={session.problem} onSignedIn={refresh} />;

  const user = session.user;
  const signOut = async () => {
    await auth.signOut();
    setSession({ state: 'out' });
    goTo({ name: 'projects' });
  };
  switch (route.name) {
    case 'project':
      return <ProjectScreen key={route.id} project={route.id} user={user} />;
    case 'admin':
      return <Admin user={user} onSignOut={signOut} />;
    default:
      return <Projects user={user} onSignOut={signOut} />;
  }
}
