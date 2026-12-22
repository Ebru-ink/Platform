import type { Page } from '../app/chrome.ts';
import { VIEWS } from '../app/store.ts';

export type ProjectPage = Page;

// hash-based app routes
export type Route =
  | { name: 'projects' }
  | { name: 'new' }
  | { name: 'settings' }
  | { name: 'admin' }
  | { name: 'feedback' }
  | { name: 'project'; id: string; page: ProjectPage };

const PAGES: readonly string[] = [...VIEWS, 'team', 'skills', 'settings'];

export function readRoute(hash = location.hash): Route {
  const path = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (path === 'admin' || path === 'new' || path === 'settings' || path === 'feedback') return { name: path };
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

// push a new hash route onto history
export function goTo(route: Route) {
  const hash = hashOf(route);
  if (location.hash !== hash) location.hash = hash;
}

// replace current hash route without pushing history
export function replaceRoute(route: Route) {
  const hash = hashOf(route);
  if (location.hash === hash) return;
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
