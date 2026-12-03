import { useEffect, useMemo, useState } from 'react';
import { App } from '../../app/App.tsx';
import { ChromeContext, type Chrome, type Page } from '../../app/chrome.ts';
import { useApp, VIEWS, type BoardBackend, type LiveInfo, type View } from '../../app/store.ts';
import { demoPeople } from '../../app/people.ts';
import { HEX } from '../../brand/palette.ts';
import { tasks as sample, team as atlas } from '../../data/atlas.ts';
import type { Task, Team } from '../../engine/types.ts';
import type { User } from '../auth.ts';
import type { ProjectRow } from '../model.ts';
import { KalemLive } from '../screens/KalemLive.tsx';
import { Me } from '../screens/Me.tsx';
import { Feedback } from '../screens/Feedback.tsx';
import { NewProject } from '../screens/NewProject.tsx';
import { ProjectsView } from '../screens/Projects.tsx';
import { Shell } from '../screens/Shell.tsx';
import { SkillsPage } from '../screens/SkillsPage.tsx';

/**
 * Development only (never in a production build): the signed-in screens drawn with made-up data, so their design can
 * be checked without an account. Open #/dev/<case>: projects, projects-empty, new, empty-board, board.
 */
const user = { $id: 'dev', name: 'ebru test 1', email: 'ebru-1@example.com', labels: ['admin'], prefs: {} } as unknown as User;

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const row = (id: string, name: string, course: string, deadline: string, archived = false) =>
  ({ $id: id, name, course, deadline, archived, timezone: 'Africa/Cairo', starts: day(-10), weekend: [5, 6], language: 'en', kalem: true, createdBy: 'dev' }) as unknown as ProjectRow;
const ROWS = [row('a1', 'Campus food survey', 'Technical English', day(5)), row('b2', 'Smart parking prototype', 'Intro to Engineering', day(19)), row('c3', 'Physics lab report', 'Physics I', day(-3), true)];

const nothing = () => undefined;
const NONE: Task[] = [];
const later = async () => undefined;
const backend: BoardBackend = {
  start: later, putBack: later, claim: later, progress: nothing, deliver: async () => true, reopen: later, give: later, findOwners: async () => 0, editTask: later, removeTask: later,
  addFile: later, addLink: later, removeEvidence: later, review: later, setPoints: nothing, addTask: async () => '', approve: later, undoLast: nothing, setRubric: later,
  addDecision: later, explain: (e) => String(e), fileUrl: () => '#',
  // Skills change the drawn board, so their design can be checked as they would look after the server said yes.
  setTaskSkills: async (id, skills) => useApp.getState().syncLive({ tasks: useApp.getState().tasks.map((t) => (t.id === id ? { ...t, skills } : t)) }),
  setMySkills: async (lists) => {
    const s = useApp.getState();
    s.syncLive({ team: { ...s.team, members: s.team.members.map((m) => (m.id === s.live?.me ? { ...m, ...lists } : m)) } });
  },
};

const info = (team: Team, me: string): LiveInfo => ({
  project: 'dev', name: team.name, course: 'Technical English', me, userId: 'dev', owner: true, kalemOn: true, archived: false, language: 'en',
  starts: day(-10), deadline: team.deadline, weekend: team.weekend, timezone: 'Africa/Cairo',
});

/** A real-looking project: the sample team's tasks, or none, drawn as a signed-in member sees them. */
function LiveCase({ tasks, start = 'home' }: { tasks: Task[]; start?: Page }) {
  useEffect(() => {
    const team: Team = tasks.length ? { ...atlas, name: 'Atlas, the campus app' } : { id: 'dev', name: 'Campus food survey', project: 'dev', today: day(0), deadline: day(18), weekend: [5, 6], members: [{ id: 'm1', name: 'ebru test 1', first: 'ebru', role: '', skills: [], capacity: 2, color: HEX.blue, tint: HEX.bone }] };
    const people = tasks.length ? demoPeople : [{ id: 'm1', name: 'ebru test 1', first: 'ebru', role: '', ink: 'blue' as const, hex: HEX.blue, text: HEX.bone, portrait: '' }];
    useApp.getState().openLive(info(team, people[0].id), team, people, tasks, { name: 'Rubric', criteria: [], sample: false }, backend);
    return () => useApp.getState().openDemo();
  }, [tasks]);
  const view = useApp((s) => s.view);
  const [page, setPage] = useState<Page>(start);
  const chrome: Chrome = useMemo(
    () => ({
      page: page === 'skills' ? page : (view as Page),
      open: (p: Page) => {
        setPage(p);
        if ((VIEWS as Page[]).includes(p)) useApp.getState().go(p as View);
      },
      KalemPanel: KalemLive,
      Me: () => <Me user={user} onSignOut={nothing} />,
    }),
    [view, page],
  );
  const live = useApp((s) => s.live);
  return live ? (
    <ChromeContext.Provider value={chrome}>
      <App page={page === 'skills' ? <SkillsPage /> : undefined} />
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
      return (
        <Shell user={user} place="projects" onSignOut={nothing}>
          <ProjectsView list={[]} error="" onRetry={nothing} />
        </Shell>
      );
    case 'new':
      return (
        <Shell user={user} place="projects" onSignOut={nothing}>
          <NewProject />
        </Shell>
      );
    case 'feedback':
      return (
        <Shell user={user} place="settings" onSignOut={nothing}>
          <Feedback />
        </Shell>
      );
    case 'empty-board':
      return <LiveCase tasks={NONE} />;
    case 'board':
      return <LiveCase key="board" tasks={sample} />;
    case 'skills':
      return <LiveCase key="skills" tasks={sample} start="skills" />;
    default:
      return <p style={{ padding: 40 }}>Cases: projects, projects-empty, new, empty-board, board, skills</p>;
  }
}
