import { useEffect, useMemo, useRef, useState } from 'react';
import type { Task } from '../../engine/types.ts';
import { handOver, useApp, usePeople, usePerson, useTeam } from '../store.ts';
import { dayOf, shortTitle, stateOf, weekOf } from './week.ts';

/** Who does a task, and what everybody would carry if somebody else did. */
function Owner({ task }: { task: Task }) {
  const { tasks, give } = useApp();
  const team = useTeam();
  const people = usePeople();
  const person = usePerson();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const owners = task.assignees.map((a) => person(a.member)).filter((p) => p !== undefined);
  const loads = useMemo(
    () => (open ? people.map((p) => weekOf(team, people, handOver(tasks, task.id, p.id)).loads.find((l) => l.id === p.id)?.ratio ?? 0) : []),
    [open, team, people, tasks, task.id],
  );

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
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

  const names = owners.map((p) => p.first).join(' and ');
  return (
    <div className="own" ref={box}>
      <button type="button" className="own-now" aria-expanded={open} aria-haspopup="listbox" aria-label={owners.length ? `${names} does it. Give it to somebody else.` : 'Nobody does it yet. Give it to somebody.'} onClick={() => setOpen(!open)}>
        {owners.length ? owners.map((p) => <img key={p.id} src={p.portrait} alt="" width={190} height={252} style={{ '--c': p.hex } as React.CSSProperties} />) : <i>?</i>}
        <svg viewBox="0 0 12 8" aria-hidden="true">
          <path d="M1.500 1.500L6 6l4.500-4.500" />
        </svg>
      </button>
      {open && (
        <ul className="own-list" role="listbox" aria-label={`Who does ${shortTitle(task)}?`}>
          <li className="own-ask">Who does it?</li>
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
                    setOpen(false);
                    if (!mine || owners.length > 1) give(task.id, p.id);
                  }}
                >
                  <img src={p.portrait} alt="" width={190} height={252} style={{ '--c': p.hex } as React.CSSProperties} />
                  <b>{p.first}</b>
                  <span>{mine && owners.length === 1 ? 'has it now' : `then at ${Math.round(loads[i] * 100)}%`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** One line of work: when, what, how far, and who. */
export function NextRow({ task, onOpen }: { task: Task; onOpen: (id: string) => void }) {
  return (
    <li className="next-row">
      <button type="button" className="next-open" onClick={() => onOpen(task.id)}>
        <b>{dayOf(task)}</b>
        <span>{shortTitle(task)}</span>
        <small data-state={task.status}>{stateOf(task)}</small>
      </button>
      <Owner task={task} />
    </li>
  );
}
