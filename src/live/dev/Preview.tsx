import { useEffect, useMemo, useState } from 'react';
import { App } from '../../app/App.tsx';
import { ChromeContext, type Chrome, type Page } from '../../app/chrome.ts';
import { planFor, useApp, VIEWS, type BoardBackend, type LiveInfo, type View } from '../../app/store.ts';
import { demoPeople } from '../../app/people.ts';
import { HEX } from '../../brand/palette.ts';
import { tasks as sample, team as atlas } from '../../data/atlas.ts';
import { applySuggestion } from '../../engine/fairguard.ts';
import type { Evidence, Task, Team } from '../../engine/types.ts';
import type { User } from '../auth.ts';
import type { ProjectRow } from '../model.ts';
import { KalemLive } from '../screens/KalemLive.tsx';
import { Me, MeEntries } from '../screens/Me.tsx';
import { Feedback } from '../screens/Feedback.tsx';
import { Introduce } from '../screens/People.tsx';
import { NewProject } from '../screens/NewProject.tsx';
import { ProjectsView } from '../screens/Projects.tsx';
import { Shell } from '../screens/Shell.tsx';
import { SkillsPage } from '../screens/SkillsPage.tsx';
import { ProjectSettings } from '../screens/ProjectSettings.tsx';

/**
 * Development only (never in a production build): the signed-in screens drawn with made-up data, so their design can
 * be checked without an account. Open #/dev/<case>: see the cases at the end.
 */
const user = { $id: 'dev', name: 'ebru test 1', email: 'ebru-1@example.com', labels: ['admin'], prefs: {} } as unknown as User;

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const row = (id: string, name: string, course: string, deadline: string, archived = false) =>
  ({ $id: id, name, course, deadline, archived, timezone: 'Africa/Cairo', starts: day(-10), language: 'en', kalem: true, createdBy: 'dev' }) as unknown as ProjectRow;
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
  starts: day(-10), deadline: team.deadline, description: 'A campus app for students: events, the map and bookings, made by five people in a term.', timezone: 'Africa/Cairo',
});

/** A task handed in with three pieces of proof: one Kalem is still reading, two it read, and its check of them together. */
const HANDED: Evidence[] = [
  { id: 'p1', kind: 'doc', title: 'Usability report, round 2.pdf', source: 'Upload', author: 'laila', at: day(-1), relevance: 0.8, seen: { summary: 'A 6 page report of 5 sessions with the booking flow, with what each person struggled with.', shows: ['5 sessions, each written up', 'The three biggest problems, ranked'], missing: ['The task list people were given'], how: 'file' } },
  { id: 'p2', kind: 'design', title: 'Heatmap, booking screen.png', source: 'Upload', author: 'laila', at: day(-1), relevance: 0.6, seen: { summary: 'A click heatmap of the booking screen; most clicks land on the date picker.', shows: ['Where people clicked'], missing: [], how: 'image' } },
  { id: 'p3', kind: 'doc', title: 'Session notes.docx', source: 'Upload', author: 'laila', at: day(0), relevance: 0.5, seen: 'reading' },
];
const TOGETHER = { complete: 0.8, summary: 'The report and the heatmap show the second round done: five sessions, the problems ranked, and where people clicked.', covered: ['Five sessions with real people', 'Problems ranked by how often they came up', 'Where people clicked'], missing: ['The task list people were given'], ask: undefined };
const withProof = (status: Task['status'], evidence: Evidence[]) =>
  sample.map((t) => (t.id === 'ATL-33' ? { ...t, status, evidence, together: evidence.length > 1 ? TOGETHER : undefined, ...(status === 'done' ? { completedAt: day(0) } : {}) } : t));

/** The sample after every move ebru suggests, each task with someone on it: nothing left to decide. */
const settled = (() => {
  let list = sample.map((t) => (t.assignees.length ? t : { ...t, assignees: [{ member: 'karim', share: 1 }] }));
  for (let i = 0; i < 20; i++) {
    const move = planFor(atlas, list).suggestions[0];
    if (!move) break;
    list = applySuggestion(list, move);
  }
  return list;
})();

/** One person's project: a few of the sample's tasks, all theirs. */
const SOLO = sample.slice(0, 4).map((t) => ({ ...t, status: t.status === 'done' ? ('todo' as const) : t.status, assignees: [{ member: 'm1', share: 1 }] }));

/** A real-looking project: the sample team's tasks, or none, drawn as a signed-in member sees them. */
function LiveCase({ tasks, start = 'home', me, open, solo = false }: { tasks: Task[]; start?: Page; me?: string; open?: string; solo?: boolean }) {
  useEffect(() => {
    const alone = solo || tasks.length === 0;
    const team: Team = !alone ? { ...atlas, name: 'Atlas, the campus app' } : { id: 'dev', name: 'Campus food survey', project: 'dev', today: day(0), deadline: day(18), members: [{ id: 'm1', name: 'ebru test 1', first: 'ebru', role: '', skills: [], color: HEX.blue, tint: HEX.bone }] };
    const people = !alone ? demoPeople : [{ id: 'm1', name: 'ebru test 1', first: 'ebru', role: '', ink: 'blue' as const, hex: HEX.blue, text: HEX.bone, portrait: '' }];
    useApp.getState().openLive(info(team, me ?? people[0].id), team, people, tasks, { name: 'Rubric', criteria: [], sample: false }, backend);
    if (open) {
      useApp.getState().go('board');
      useApp.getState().openTask(open);
    }
    return () => useApp.getState().openDemo();
  }, [tasks, me, open, solo]);
  const view = useApp((s) => s.view);
  const [page, setPage] = useState<Page>(start);
  const chrome: Chrome = useMemo(
    () => ({
      page: page === 'skills' || page === 'settings' ? page : (view as Page),
      open: (p: Page) => {
        setPage(p);
        if ((VIEWS as Page[]).includes(p)) useApp.getState().go(p as View);
      },
      KalemPanel: KalemLive,
      Me: () => <Me user={user} onSignOut={nothing} />,
      MeMenu: ({ close }) => <MeEntries user={user} onSignOut={nothing} close={close} />,
    }),
    [view, page],
  );
  const live = useApp((s) => s.live);
  return live ? (
    <ChromeContext.Provider value={chrome}>
      <App page={page === 'skills' ? <SkillsPage /> : page === 'settings' ? <ProjectSettings project="dev" /> : undefined} />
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
    case 'intro':
      return (
        <Shell user={user} place="projects" onSignOut={nothing}>
          <Introduce user={user} onDone={later} />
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
    case 'calm':
      return <LiveCase key="calm" tasks={settled} />;
    case 'solo':
      return <LiveCase key="solo" tasks={SOLO} solo />;
    case 'skills':
      return <LiveCase key="skills" tasks={sample} start="skills" />;
    case 'settings':
      return <LiveCase key="settings" tasks={sample} start="settings" />;
    case 'hand-in':
      return <LiveCase key="hand-in" tasks={withProof('doing', HANDED)} me="laila" open="ATL-33" start="board" />;
    case 'hand-in-empty':
      return <LiveCase key="hand-in-empty" tasks={withProof('doing', [])} me="laila" open="ATL-33" start="board" />;
    case 'handed':
      return <LiveCase key="handed" tasks={withProof('done', HANDED.slice(0, 2))} me="laila" open="ATL-33" start="board" />;
    case 'check':
      return <LiveCase key="check" tasks={withProof('done', HANDED.slice(0, 2))} me="omar" open="ATL-33" start="board" />;
    default:
      return <p style={{ padding: 40 }}>Cases: projects, projects-empty, new, empty-board, board, calm, solo, skills, settings, hand-in, hand-in-empty, handed, check</p>;
  }
}
