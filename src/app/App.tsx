import { useEffect, useMemo, useRef } from 'react';
import { Flower } from '../brand/Mark.tsx';
import { HEX } from '../brand/palette.ts';
import { daysBetween, shortDate } from '../engine/calendar.ts';
import { alerts, forecast } from '../engine/fairguard.ts';
import { Board } from './board/Board.tsx';
import { Guard } from './guard/Guard.tsx';
import { Home } from './home/Home.tsx';
import { KalemPanel } from './kalem/Panel.tsx';
import { gsap, reducedMotion } from './motion.ts';
import { Proof } from './proof/Proof.tsx';
import { Report } from './report/Report.tsx';
import { Rubric } from './rubric/Rubric.tsx';
import { TaskSheet } from './sheet/TaskSheet.tsx';
import { embedded } from './embed.ts';
import { LINKS } from '../links.ts';
import { useApp, usePeople, useT, useTeam, VIEWS, type View } from './store.ts';
import { useChrome } from './chrome.ts';
import { TourHand } from './TourHand.tsx';

const NAV: Record<View, { label: string; color: string; short?: string }> = {
  home: { label: 'Dashboard', short: 'Home', color: HEX.blue },
  board: { label: 'Board', color: HEX.bone },
  proof: { label: 'Proof', color: HEX.verm },
  rubric: { label: 'Rubric', color: HEX.teal },
  guard: { label: 'Guard', color: HEX.saff },
  report: { label: 'Report', color: HEX.pink },
};

const VIEW = { home: Home, board: Board, proof: Proof, rubric: Rubric, guard: Guard, report: Report };

/** One drop per room. The open one is larger, and carries the colour of the room. */
function Rail() {
  const { view, go, kalem, setKalem } = useApp();
  return (
    <nav className="rail" aria-label="Views" data-tour="rail">
      <a
        className="rail-home"
        href={LINKS.site}
        aria-label={embedded ? 'ebru' : 'ebru, back to the website'}
        onClick={(e) => {
          if (!embedded) return;
          e.preventDefault();
          go('home');
        }}
      >
        <Flower />
      </a>
      <ul>
        {VIEWS.map((v, i) => (
          <li key={v}>
            <button type="button" className="rail-drop" aria-current={view === v ? 'page' : undefined} data-view={v} style={{ '--c': NAV[v].color } as React.CSSProperties} onClick={() => go(v)}>
              <i />
              <span data-short={NAV[v].short}>{NAV[v].label}</span>
              <kbd>{i + 1}</kbd>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="rail-eye" aria-pressed={kalem} aria-label="Ask Kalem" onClick={() => setKalem(!kalem)}>
        <i>
          <u />
        </i>
        <span>Kalem</span>
      </button>
    </nav>
  );
}

function Top() {
  const { tasks, go, setMember, view, member, reset, live, lang, setLang } = useApp();
  const team = useTeam();
  const people = usePeople();
  const chrome = useChrome();
  const t = useT();
  const f = useMemo(() => forecast(team, tasks), [team, tasks]);
  const left = daysBetween(team.today, team.deadline);
  const count = (...states: string[]) => tasks.filter((t) => states.includes(t.status)).length;
  return (
    <header className="top">
      <div className="top-name">
        {live ? (
          <>
            <h1>{live.name}</h1>
            <p className="top-live">
              {chrome && (
                <button type="button" onClick={chrome.back}>
                  {t('top.projects')}
                </button>
              )}
              {chrome && (
                <button type="button" onClick={chrome.openTeam}>
                  {t('top.team')}
                </button>
              )}
              {chrome && live.owner && (
                <button type="button" onClick={chrome.openSettings}>
                  {t('top.settings')}
                </button>
              )}
              <button type="button" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
                {t('lang.switch')}
              </button>
            </p>
          </>
        ) : (
          <>
            <h1>Atlas, the campus app</h1>
            <p>Sample team. Everything runs in this browser.</p>
          </>
        )}
      </div>
      <p className="top-due">
        {shortDate(team.deadline)}, <b>{left} days left</b>
      </p>
      <button type="button" className="top-count" onClick={() => go('board')}>
        <b>{count('todo', 'backlog')}</b> to do, <b>{count('doing', 'review')}</b> in the water, <b>{count('done')}</b> done
      </button>
      <ul className="top-team" data-tour="team">
        {people.map((p) => {
          const load = f.members.find((m) => m.member.id === p.id)?.peak.ratio ?? 0;
          return (
            <li key={p.id}>
              <button
                type="button"
                className="face"
                data-on={(view === 'proof' || view === 'report') && member === p.id}
                style={{ '--c': p.hex, '--load': Math.min(1, load) } as React.CSSProperties}
                aria-label={`${p.name}, busiest day ${Math.round(load * 100)} percent`}
                onClick={() => {
                  setMember(p.id);
                  if (view !== 'proof' && view !== 'report') go('report');
                }}
              >
                <img src={p.portrait} alt="" />
                <span className="face-tip">
                  <b>{p.first}</b> {Math.round(load * 100)}% on the hardest day
                </span>
                {load > 1 && <em>!</em>}
              </button>
            </li>
          );
        })}
      </ul>
      {!live && (
        <button type="button" className="top-reset" onClick={reset}>
          Reset the demo
        </button>
      )}
    </header>
  );
}

function Toast() {
  const { note, clearNote } = useApp();
  if (!note) return null;
  return (
    <div className="toast" data-tone={note.tone} role="status" key={note.id}>
      <span>{note.text}</span>
      {note.undo && (
        <button
          type="button"
          onClick={() => {
            note.undo!();
            clearNote();
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
}

export function App() {
  const { view, open, kalem, tasks, go, openTask, setKalem, touring, live } = useApp();
  const team = useTeam();
  const people = usePeople();
  const chrome = useChrome();
  const Kalem = chrome?.KalemPanel ?? KalemPanel;
  const stage = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const Current = VIEW[view];
  const worst = useMemo(() => alerts(forecast(team, tasks))[0], [team, tasks]);

  // A room opens like a drop: its colour spreads from the drop that was pressed.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reducedMotion()) return;
    const button = document.querySelector<HTMLElement>(`.rail-drop[data-view="${view}"] i`);
    const box = button?.getBoundingClientRect();
    const host = stage.current!.getBoundingClientRect();
    const x = box ? box.left + box.width / 2 - host.left : 0;
    const y = box ? box.top + box.height / 2 - host.top : host.height / 2;
    gsap.fromTo(stage.current, { clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${Math.hypot(host.width, host.height) * 1.05}px at ${x}px ${y}px)`, duration: 0.9, ease: 'power3.inOut', clearProps: 'clipPath' });
  }, [view]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
      if (event.key === 'Escape') {
        if (open) openTask(null);
        else if (kalem) setKalem(false);
      } else if (/^[1-6]$/.test(event.key)) go(VIEWS[Number(event.key) - 1]);
      else if (event.key === 'k') setKalem(!kalem);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, kalem, go, openTask, setKalem]);

  return (
    <div className="app" data-view={view} data-touring={touring}>
      <div className="app-under" style={{ background: 'var(--ink)' }} />
      <Rail />
      <div className="stage" ref={stage} key={view} data-view={view}>
        <Top />
        <main className="room">
          <Current />
        </main>
        {view === 'board' && worst && (
          <button type="button" className="storm" data-tour="storm" onClick={() => go('guard')}>
            <i style={{ background: people.find((p) => p.id === worst.member.id)?.hex ?? HEX.saff }} />
            <span>
              <b>
                {worst.member.first} goes under on {worst.weekday}.
              </b>{' '}
              {Math.round(worst.ratio * 100)}% of what one person can carry.
            </span>
            <em>See the smallest move</em>
          </button>
        )}
      </div>
      <TaskSheet />
      <Kalem />
      <Toast />
      <TourHand />
      {!live && <p className="app-note">Sample team. A prototype: everything runs in this browser.</p>}
    </div>
  );
}
