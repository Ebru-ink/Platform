import { useEffect, useMemo } from 'react';
import { App } from '../../app/App.tsx';
import { ChromeContext, type Chrome } from '../../app/chrome.ts';
import { useApp, type BoardBackend } from '../../app/store.ts';
import { HEX } from '../../brand/palette.ts';
import type { Team } from '../../engine/types.ts';
import type { User } from '../auth.ts';
import type { ProjectRow } from '../model.ts';
import { Admin } from '../screens/Admin.tsx';
import { KalemLive } from '../screens/KalemLive.tsx';
import { ProjectsView } from '../screens/Projects.tsx';
import { Shell } from '../screens/Shell.tsx';

/**
 * Development only (never in a production build): the signed-in screens drawn with made-up data, so their design can
 * be checked without an account. Open #/dev/<case>: projects, projects-empty, new, admin, empty-board.
 */
const user = { $id: 'dev', name: 'ebru test 1', email: 'ebru-1@example.com', labels: ['admin'], prefs: {} } as unknown as User;

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const row = (id: string, name: string, course: string, deadline: string, archived = false) =>
  ({ $id: id, name, course, deadline, archived, timezone: 'Africa/Cairo', starts: day(-10), weekend: [5, 6], language: 'en', kalem: true, createdBy: 'dev' }) as unknown as ProjectRow;
const ROWS = [row('a1', 'Campus food survey', 'Technical English', day(5)), row('b2', 'Smart parking prototype', 'Intro to Engineering', day(19)), row('c3', 'Physics lab report', 'Physics I', day(-3), true)];

const nothing = () => undefined;
const backend: BoardBackend = {
  start: nothing, putBack: nothing, progress: nothing, deliver: () => false, give: nothing, findOwners: nothing, addFile: nothing, addLink: nothing,
  removeEvidence: nothing, review: nothing, setPoints: nothing, addTask: () => '', approve: nothing, undoLast: nothing, setRubric: nothing,
};

function EmptyBoard() {
  useEffect(() => {
    const team: Team = {
      id: 'dev', name: 'Campus food survey', project: 'dev', today: day(0), deadline: day(18), weekend: [5, 6],
      members: [{ id: 'm1', name: 'ebru test 1', first: 'ebru', role: '', skills: [], capacity: 2, color: HEX.blue, tint: '#dfe3ff' }],
    };
    const people = [{ id: 'm1', name: 'ebru test 1', first: 'ebru', role: '', ink: 'blue' as const, hex: HEX.blue, text: HEX.bone, portrait: './ebru/show/cameo-3.webp' }];
    useApp.getState().openLive(
      { project: 'dev', name: 'Campus food survey', course: 'Technical English', me: 'm1', userId: 'dev', owner: true, kalemOn: true, archived: false, language: 'en' },
      team, people, [], { name: 'Rubric', criteria: [], sample: false }, backend,
    );
    return () => useApp.getState().openDemo();
  }, []);
  const chrome: Chrome = useMemo(() => ({ back: nothing, openTeam: nothing, openSettings: nothing, KalemPanel: KalemLive }), []);
  const live = useApp((s) => s.live);
  return live ? (
    <ChromeContext.Provider value={chrome}>
      <App />
    </ChromeContext.Provider>
  ) : null;
}

export default function Preview({ which }: { which: string }) {
  switch (which) {
    case 'projects':
      return (
        <Shell user={user} place="projects" onSignOut={nothing}>
          <ProjectsView list={ROWS} error="" onRetry={nothing} />
        </Shell>
      );
    case 'projects-empty':
    case 'new':
      return (
        <Shell user={user} place="projects" onSignOut={nothing}>
          <ProjectsView key={which} list={[]} error="" onRetry={nothing} startOpen={which === 'new'} />
        </Shell>
      );
    case 'admin':
      return <Admin user={user} onSignOut={async () => undefined} />;
    case 'empty-board':
      return <EmptyBoard />;
    default:
      return <p style={{ padding: 40 }}>Cases: projects, projects-empty, new, admin, empty-board</p>;
  }
}
