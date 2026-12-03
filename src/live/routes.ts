import type { Page } from '../app/chrome.ts';
import { VIEWS } from '../app/store.ts';

/** A page inside a project: one of the board's rooms, the team, or the project's settings. */
export type ProjectPage = Page;

/** Where the person is. Routes live in the hash, so the site serves one page for all of them. */
export type Route =
  | { name: 'projects' }
  | { name: 'new' }
  | { name: 'settings' }
  | { name: 'admin' }
  | { name: 'feedback' }
  | { name: 'demo' }
  | { name: 'project'; id: string; page: ProjectPage };

const PAGES: readonly string[] = [...VIEWS, 'team', 'skills', 'settings'];

export function readRoute(hash = location.hash): Route {
  const path = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (path === 'demo' || path === 'admin' || path === 'new' || path === 'settings' || path === 'feedback') return { name: path };
  const project = /^p\/([A-Za-z0-9._-]{1,36})(?:\/([a-z]+))?$/.exec(path);
  if (project) {
    const page = project[2] && PAGES.includes(project[2]) ? (project[2] as ProjectPage) : 'home';
    return { name: 'project', id: project[1], page };
  }
  return { name: 'projects' };
}

export function hashOf(route: Route): string {
  switch (route.name) {
    case 'project':
      return route.page === 'home' ? `#/p/${route.id}` : `#/p/${route.id}/${route.page}`;
    case 'projects':
      return '#/';
    default:
      return `#/${route.name}`;
  }
}

/** Opens a route as a new step in the history, so the back button returns. */
export function goTo(route: Route) {
  const hash = hashOf(route);
  if (location.hash !== hash) location.hash = hash;
}

/** Changes the route without a new step in the history (a room inside the same project). */
export function replaceRoute(route: Route) {
  const hash = hashOf(route);
  if (location.hash === hash) return;
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
