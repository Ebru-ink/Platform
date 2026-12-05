import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Flower } from '../brand/Mark.tsx';
import { HEX } from '../brand/palette.ts';
import { daysBetween } from '../engine/calendar.ts';
import { formatDay, type Key } from '../i18n/index.ts';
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
import { Palette, openPalette, PALETTE_KEY } from './palette/Palette.tsx';
import { Avatar, Button } from './ui.tsx';

/** Each room keeps one of ebru's inks: its drop in the rail, its accent inside. */
export const ROOM_INK: Record<View, string> = {
  home: HEX.blue,
  board: HEX.bone,
  proof: HEX.verm,
  rubric: HEX.teal,
  guard: HEX.saff,
  report: HEX.pink,
};

const VIEW = { home: Home, board: Board, proof: Proof, rubric: Rubric, guard: Guard, report: Report };

/** The rooms a phone keeps behind "More", so its bar holds five even places. */
const MORE_ROOMS: View[] = ['rubric', 'guard', 'report'];

/** On a phone: the rest of the rooms and the person's own entries, in a small sheet above the bar. */
function More({ onClose }: { onClose: () => void }) {
  const { view, go } = useApp();
  const chrome = useChrome();
  const t = useT();
  const onPage = chrome?.page && chrome.page !== view;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <>
      <div className="more-scrim" onClick={onClose} />
      <div className="menu more-sheet" role="menu" aria-label={t('rail.moreLabel')}>
        {MORE_ROOMS.map((v) => (
          <button
            key={v}
            type="button"
            role="menuitem"
            aria-current={!onPage && view === v ? 'page' : undefined}
            style={{ '--c': ROOM_INK[v] } as React.CSSProperties}
            onClick={() => {
              onClose();
              if (chrome) chrome.open(v);
              else go(v);
            }}
          >
            <i aria-hidden="true" />
            {t(`room.${v}` as Key)}
          </button>
        ))}
        {chrome?.MeMenu && (
          <>
            <hr />
            <chrome.MeMenu close={onClose} />
          </>
        )}
      </div>
    </>
  );
}

/** One drop per room, Kalem, and (in a real project) the person. On a phone: five even places, Kalem large in the middle. */
function Rail() {
  const { view, go, kalem, setKalem, live } = useApp();
  const chrome = useChrome();
  const t = useT();
  const [more, setMore] = useState(false);
  const closeMore = useCallback(() => setMore(false), []);
  const onPage = chrome?.page && chrome.page !== view;
  // the sheet closes whenever a place is opened, from the bar or from inside it
  useEffect(() => setMore(false), [view, chrome?.page]);
  const inMore = !onPage && MORE_ROOMS.includes(view);
  return (
    <>
      <nav className="rail" aria-label={t('rail.label')} data-tour="rail">
        <a
          className="rail-home"
          href={live ? '#/' : LINKS.site}
          aria-label={live ? t('rail.projects') : embedded ? 'ebru' : t('rail.site')}
          title={live ? t('rail.projects') : undefined}
          onClick={(e) => {
            if (!embedded) return;
            e.preventDefault();
            go('home');
          }}
        >
          <Flower />
        </a>
        <ul role="list">
          {VIEWS.map((v, i) => (
            <li key={v} data-view={v} data-more={MORE_ROOMS.includes(v) || undefined}>
              <button
                type="button"
                className="rail-drop"
                aria-current={!onPage && view === v ? 'page' : undefined}
                data-view={v}
                style={{ '--c': ROOM_INK[v] } as React.CSSProperties}
                onClick={() => (chrome ? chrome.open(v) : go(v))}
              >
                <i />
                <span>{t(`room.${v}` as Key)}</span>
                <kbd>{i + 1}</kbd>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="rail-eye" aria-pressed={kalem} aria-label={t('rail.kalem')} onClick={() => setKalem(!kalem)}>
          <i>
            <u />
          </i>
          <span>{t('kalem.title')}</span>
        </button>
        <button
          type="button"
          className="rail-drop rail-more"
          aria-label={t('rail.moreLabel')}
          aria-haspopup="menu"
          aria-expanded={more}
          aria-current={inMore ? 'page' : undefined}
          onClick={() => setMore(!more)}
        >
          <i>
            <b />
          </i>
          <span>{t('rail.more')}</span>
        </button>
        {chrome?.Me && <chrome.Me />}
      </nav>
      {more && <More onClose={closeMore} />}
    </>
  );
}

/** When the project ends, in words: "Due Sat 12 Dec · 14 days left". */
function Due() {
  const team = useTeam();
  const { lang } = useApp();
  const t = useT();
  const left = daysBetween(team.today, team.deadline);
  const when = left > 1 ? t('top.daysLeft', { n: left }) : left === 1 ? t('top.dayLeft') : left === 0 ? t('top.dueToday') : t('top.late', { n: -left });
  return (
    <span className="top-due" data-late={left < 0 || undefined}>
      {t('top.due', { day: formatDay(lang, team.deadline) })} <b>{when}</b>
    </span>
  );
}

/** The way to everything from the keyboard: looks like a search, opens the palette. */
function Search() {
  const t = useT();
  return (
    <button type="button" className="top-search" onClick={openPalette} aria-label={`${t('palette.label')} (${PALETTE_KEY})`} aria-keyshortcuts="Control+K Meta+K">
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" />
        <path d="m13 13 4 4" />
      </svg>
      <span>{t('palette.search')}</span>
      <kbd>{PALETTE_KEY}</kbd>
    </button>
  );
}

/** The project's name and deadline, its people, and the ways to the team and the settings. */
function Header() {
  const { live, reset } = useApp();
  const people = usePeople();
  const chrome = useChrome();
  const t = useT();
  if (!live || !chrome) {
    return (
      <header className="top">
        <div className="top-name">
          <h1>Atlas, the campus app</h1>
          <p>
            Sample team. Everything runs in this browser. <Due />
          </p>
        </div>
        <div className="top-end">
          <Search />
          <Button tone="secondary" small onClick={reset}>
            Reset the demo
          </Button>
        </div>
      </header>
    );
  }
  const shown = people.slice(0, 5);
  return (
    <header className="top">
      <div className="top-name">
        <h1 dir="auto">{live.name}</h1>
        <p>
          {live.course && <span dir="auto">{live.course}</span>}
          <Due />
          {live.archived && <span className="top-archived">{t('top.archived')}</span>}
        </p>
      </div>
      <div className="top-end">
        <Search />
        <button type="button" className="top-team" onClick={() => chrome.open('team')} aria-label={t('top.teamOf', { n: people.length })}>
          <span className="top-faces">
            {shown.map((p) => (
              <Avatar key={p.id} person={p} size={34} ring />
            ))}
          </span>
          {people.length > shown.length && <span className="top-more">+{people.length - shown.length}</span>}
        </button>
        <Button tone="secondary" small aria-current={chrome.page === 'skills' ? 'page' : undefined} onClick={() => chrome.open('skills')}>
          {t('skills.open')}
        </Button>
        {!live.archived && (
          <Button tone="secondary" small onClick={() => chrome.open('team', 'invite')}>
            {t('top.invite')}
          </Button>
        )}
        <button type="button" className="top-icon" aria-label={t('top.settings')} title={t('top.settings')} aria-current={chrome.page === 'settings' ? 'page' : undefined} onClick={() => chrome.open('settings')}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z" />
            <path d="M19.4 13.5c.1-.5.1-1 .1-1.5s0-1-.1-1.5l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5a7.6 7.6 0 0 0-2.6 1.5l-2.4-1-2 3.4 2 1.6c-.1.5-.1 1-.1 1.5s0 1 .1 1.5l-2 1.6 2 3.4 2.4-1c.8.7 1.6 1.2 2.6 1.5l.4 2.5h4l.4-2.5c1-.3 1.8-.8 2.6-1.5l2.4 1 2-3.4-2-1.6Z" />
          </svg>
        </button>
      </div>
    </header>
  );
}

function Toast() {
  const { note, clearNote } = useApp();
  const t = useT();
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
          {t('toast.undo')}
        </button>
      )}
    </div>
  );
}

/**
 * The board: the rail, the project's header, and a room (or, in a real project, one of its pages: the team or the
 * settings), with the task panel and Kalem beside it.
 */
export function App({ page }: { page?: ReactNode }) {
  const { view, open, kalem, go, openTask, setKalem, touring, live } = useApp();
  const chrome = useChrome();
  const Kalem = chrome?.KalemPanel ?? KalemPanel;
  const stage = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const Current = VIEW[view];
  const where = page ? (chrome?.page ?? 'page') : view;

  // A room opens like a drop: its colour spreads from the drop that was pressed.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reducedMotion() || page) return;
    const button = document.querySelector<HTMLElement>(`.rail-drop[data-view="${view}"] i`);
    const box = button?.getBoundingClientRect();
    const host = stage.current!.getBoundingClientRect();
    const x = box ? box.left + box.width / 2 - host.left : 0;
    const y = box ? box.top + box.height / 2 - host.top : host.height / 2;
    gsap.fromTo(stage.current, { clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${Math.hypot(host.width, host.height) * 1.05}px at ${x}px ${y}px)`, duration: 0.7, ease: 'power3.inOut', clearProps: 'clipPath' });
  }, [view, page]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable], [role="dialog"], [role="alertdialog"]')) return;
      if (event.key === 'Escape') {
        if (open) openTask(null);
        else if (kalem) setKalem(false);
      } else if (/^[1-6]$/.test(event.key)) {
        const v = VIEWS[Number(event.key) - 1];
        if (chrome) chrome.open(v);
        else go(v);
      } else if (event.key === 'k') setKalem(!kalem);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, kalem, go, openTask, setKalem, chrome]);

  return (
    <div className="app" data-view={where} data-touring={touring} data-live={live ? true : undefined} data-sheet={open ? true : undefined} data-kalem={kalem && live ? true : undefined}>
      <Rail />
      <div className="stage" ref={stage} key={where} data-view={where} style={{ '--accent': page ? HEX.bone : ROOM_INK[view] } as React.CSSProperties}>
        <Header />
        <main className="room" id="main">
          {page ? <div className="scroll">{page}</div> : <Current />}
        </main>
      </div>
      <TaskSheet />
      <Kalem />
      <Toast />
      <TourHand />
      <Palette />
    </div>
  );
}
