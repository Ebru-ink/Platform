import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { daysBetween } from '../../engine/calendar.ts';
import { forecast } from '../../engine/fairguard.ts';
import type { Task } from '../../engine/types.ts';
import { formatList } from '../../i18n/index.ts';
import { StatusGlyph } from '../Glyph.tsx';
import { rightsOf } from '../rights.ts';
import { handOver, useApp, usePeople, usePerson, useT, useTeam } from '../store.ts';
import { Progress } from '../ui.tsx';
import { dayOf, isOpen, shortTitle, weekOf } from './week.ts';

/** Who does a task, and what everybody would carry if somebody else did. Only people who may give it away can. */
function Owner({ task }: { task: Task }) {
  const { tasks, give, say, live, backend, lang } = useApp();
  const t = useT();
  const team = useTeam();
  const people = usePeople();
  const person = usePerson();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<React.CSSProperties | null>(null);
  const owners = task.assignees.map((a) => person(a.member)).filter((p) => p !== undefined);
  const steers = rightsOf(task, live).steers;
  const loads = useMemo(
    () => (open ? people.map((p) => weekOf(team, people, handOver(tasks, task.id, p.id)).loads.find((l) => l.id === p.id)?.ratio ?? 0) : []),
    [open, team, people, tasks, task.id],
  );

  //the list lives above the page, so no card cuts it; it opens on the side with room and closes when the page moves
  useLayoutEffect(() => {
    if (!open) return setPlace(null);
    const at = box.current!.getBoundingClientRect();
    const high = list.current?.offsetHeight ?? 320;
    const below = window.innerHeight - at.bottom;
    const rtl = document.documentElement.dir === 'rtl';
    const side = rtl ? { left: Math.max(8, at.left) } : { right: Math.max(8, window.innerWidth - at.right) };
    setPlace(below >= high + 16 || below >= at.top ? { ...side, top: at.bottom + 8 } : { ...side, bottom: window.innerHeight - at.top + 8 });
    const close = () => setOpen(false);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('resize', close);
      document.removeEventListener('scroll', close, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  const choose = async (member: string) => {
    setOpen(false);
    // The sample says what happened itself, with its own undo.
    if (!live) return void give(task.id, member);
    const before = forecast(team, tasks).balance;
    try {
      await give(task.id, member);
      const after = forecast(team, useApp.getState().tasks).balance;
      say(t('own.given', { name: person(member)?.first ?? '', a: before, b: after }), 'good');
    } catch (e) {
      say(backend ? backend.explain(e) : t('error.generic'), 'warn');
    }
  };

  const names = formatList(lang, owners.map((p) => p.first));
  const faces = owners.length ? owners.map((p) => <img key={p.id} src={p.portrait} alt="" width={190} height={252} style={{ '--c': p.hex } as React.CSSProperties} />) : <i>?</i>;
  if (!steers)
    return (
      <div className="own">
        <span className="own-now" data-static="true" title={owners.length ? names : t('task.nobody')}>
          {faces}
        </span>
      </div>
    );
  return (
    <div className="own" ref={box}>
      <button type="button" className="own-now" aria-expanded={open} aria-haspopup="listbox" aria-label={owners.length ? t('own.is', { names }) : t('own.none')} onClick={() => setOpen(!open)}>
        {faces}
        <svg viewBox="0 0 12 8" aria-hidden="true">
          <path d="M1.500 1.500L6 6l4.500-4.500" />
        </svg>
      </button>
      {open &&
        createPortal(
        <ul ref={list} className="own-list" role="listbox" aria-label={t('own.list', { title: shortTitle(task) })} style={place ?? { visibility: 'hidden', top: 0, left: 0 }} data-down={place?.top !== undefined || undefined}>
          <li className="own-ask">{t('own.ask')}</li>
          {people.map((p, i) => {
            const mine = owners.some((o) => o.id === p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={mine}
                  data-full={loads[i] > 1}
                  onClick={() => {
                    if (!mine || owners.length > 1) void choose(p.id);
                    else setOpen(false);
                  }}
                >
                  <img src={p.portrait} alt="" width={190} height={252} style={{ '--c': p.hex } as React.CSSProperties} />
                  <b>{p.first}</b>
                  <span>{mine && owners.length === 1 ? t('own.has') : t('own.then', { n: Math.round(loads[i] * 100) })}</span>
                </button>
              </li>
            );
          })}
        </ul>,
          document.body,
        )}
    </div>
  );
}

/**
 * One line of work: how far it is (one mark), what it is, the skill it needs, by when, and who. It shows that it is
 * saving while the server has a change.
 */
export function NextRow({ task, onOpen }: { task: Task; onOpen: (id: string) => void }) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const today = useApp((s) => s.team.today);
  const saving = useApp((s) => s.saving[task.id] === true);
  const late = isOpen(task) && task.due < today;
  if (saving) {
    return (
      <li className="next-row next-saving" aria-busy="true">
        <Progress label={t('live.loading')} size="row" />
      </li>
    );
  }
  return (
    <li className="next-row">
      <button type="button" className="next-open" onClick={() => onOpen(task.id)}>
        <time className="next-day" dateTime={task.due} data-late={late || undefined} title={late ? t('task.late', { n: daysBetween(task.due, today) }) : undefined}>
          {dayOf(lang, task)}
        </time>
        <span className="next-name">
          <StatusGlyph task={task} late={late} />
          <span className="next-title" dir="auto">{shortTitle(task)}</span>
        </span>
        {task.skills[0] ? (
          <small className="next-skill" dir="auto">
            {task.skills[0]}
          </small>
        ) : (
          <small className="next-skill" aria-hidden="true" />
        )}
      </button>
      <Owner task={task} />
    </li>
  );
}
