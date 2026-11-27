/** Where the person is. Routes live in the hash, so the site serves one page for all of them. */
export type Route = { name: 'projects' } | { name: 'demo' } | { name: 'project'; id: string } | { name: 'admin' };

export function readRoute(hash = location.hash): Route {
  const path = hash.replace(/^#\/?/, '');
  if (path === 'demo') return { name: 'demo' };
  if (path === 'admin') return { name: 'admin' };
  const project = /^p\/([A-Za-z0-9._-]{1,36})$/.exec(path);
  if (project) return { name: 'project', id: project[1] };
  return { name: 'projects' };
}

export function hashOf(route: Route): string {
  switch (route.name) {
    case 'project':
      return `#/p/${route.id}`;
    case 'projects':
      return '#/';
    default:
      return `#/${route.name}`;
  }
}

export function goTo(route: Route) {
  const hash = hashOf(route);
  if (location.hash !== hash) location.hash = hash;
}
