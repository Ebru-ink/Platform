import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import { HEX } from '../../brand/palette.ts';
import { shortDate, weekdayName } from '../../engine/calendar.ts';
import { contributionReport, evidenceConfidence, proveTask, round1 } from '../../engine/fairproof.ts';
import { forecast } from '../../engine/fairguard.ts';
import type { Task } from '../../engine/types.ts';
import { plop } from '../../site/ui/sound.ts';
import { gsap, reducedMotion, useGSAP } from '../motion.ts';
import { Empty } from '../Empty.tsx';
import { useApp, usePeople, usePerson, useT, useTeam } from '../store.ts';
import { Water } from './water.ts';
import './board.css';

const title = (t: Task) => t.title.replace(' — ', ', ');

function Slip({ task, risky, onGrab }: { task: Task; risky: boolean; onGrab: (task: Task, e: ReactPointer) => void }) {
  const person = usePerson();
  const openTask = useApp((s) => s.openTask);
  const who = task.assignees.map((a) => person(a.member)!).filter(Boolean);
  return (
    <li className="slip" data-id={task.id} data-tour={task.id === 'ATL-28' ? 'slip' : undefined}>
      <button type="button" onPointerDown={(e) => onGrab(task, e)} onClick={() => openTask(task.id)}>
        <i className="slip-drop" style={{ '--s': `${13 + Math.sqrt(task.points) * 8}px`, background: who[0]?.hex ?? 'transparent' } as React.CSSProperties} title={`Difficulty ${task.points}`}>
          <u>{task.points}</u>
        </i>
        <span>
          <b>{title(task)}</b>
          <small>
            {who.length ? who.map((w) => w.first).join(' and ') : 'Nobody yet'}, {weekdayName(task.due, 'short')} {Number(task.due.slice(8))}
            {risky && <em>at risk</em>}
          </small>
        </span>
      </button>
    </li>
  );
}

/** Tasks go from paper, into the water, into the picture. */
export function Board() {
  const { tasks, openTask, start, putBack, deliver, addTask, say, fresh, go, setMember } = useApp();
  const team = useTeam();
  const tr = useT();
  const people = usePeople();
  const person = usePerson();
  const canvas = useRef<HTMLCanvasElement>(null);
  const bath = useRef<HTMLDivElement>(null);
  const water = useRef<Water | null>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const ghost = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; kind: 'slip' | 'float' } | null>(null);
  const [over, setOver] = useState<'water' | 'picture' | 'paper' | null>(null);
  const [reading, setReading] = useState<{ id: string; x: number; y: number } | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftFor, setDraftFor] = useState<string | null>(null);

  const todo = tasks.filter((t) => t.status === 'todo').sort((a, b) => a.due.localeCompare(b.due));
  const later = tasks.filter((t) => t.status === 'backlog');
  const floating = tasks.filter((t) => t.status === 'doing' || t.status === 'review');
  const empty = tasks.filter((t) => t.status === 'done' && proveTask(t).pending);
  const report = useMemo(() => contributionReport(team, tasks), [team, tasks]);
  const risk = useMemo(() => new Set(forecast(team, tasks).members.flatMap((m) => m.atRisk)), [team, tasks]);
  const byShare = [...report.members].sort((a, b) => b.share - a.share);

  // One bath for everything that floats and everything that is proven
  useEffect(() => {
    let w: Water;
    try {
      w = new Water(canvas.current!);
    } catch {
      bath.current!.dataset.inkFailed = '';
      return;
    }
    water.current = w;
    const measure = () => {
      const box = bath.current!;
      const W = box.clientWidth;
      const H = box.clientHeight;
      const narrow = W < 820;
      const side = narrow ? W : Math.min(W * 0.42, 560);
      // The picture takes the room that the count and the list under it leave.
      const below = box.querySelector<HTMLElement>('.proven')?.offsetHeight ?? 240;
      const r = narrow ? Math.min(W * 0.36, 150) : Math.max(84, Math.min(side * 0.4, (H - below - 92 - 148) / 2));
      w.layout = {
        width: W,
        height: H,
        picture: narrow ? { x: W / 2, y: H - r - 400, r } : { x: W - side / 2 - 6, y: 92 + r, r },
        tray: narrow ? { left: 20, top: 84, right: W - 20, bottom: H - r * 2 - 450 } : { left: 26, top: 96, right: W - side - 14, bottom: H - 96 },
      };
      box.style.setProperty('--px', `${w.layout.picture.x}px`);
      box.style.setProperty('--py', `${w.layout.picture.y}px`);
      box.style.setProperty('--pr', `${r}px`);
      box.style.setProperty('--side', `${side}px`);
      w.arrange();
    };
    const ro = new ResizeObserver(measure);
    ro.observe(bath.current!);
    measure();
    w.sync(useApp.getState().tasks);
    const tick = (_t: number, deltaMs: number) => {
      w.frame(deltaMs);
      for (const f of w.floats) {
        const el = labels.current.get(f.id);
        if (!el) continue;
        const [x, y] = w.toPixels(f.x, f.y);
        const r = f.r * w.layout.height;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        el.style.setProperty('--r', `${r.toFixed(1)}px`);
      }
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      ro.disconnect();
      w.dispose();
      water.current = null;
    };
  }, []);

  useEffect(() => {
    water.current?.sync(tasks);
  }, [tasks]);
  useEffect(() => {
    if (water.current) water.current.focus = lit;
  }, [lit]);

  // A drop that has just been proven lands in the picture.
  useEffect(() => {
    const w = water.current;
    if (!fresh || !w || Date.now() - fresh.at > 900) return;
    w.pulse(w.layout.picture.x, w.layout.picture.y, 0.5);
    plop(0.8, 0.9);
    const el = document.querySelector('.proven-sum b');
    if (el && !reducedMotion()) gsap.fromTo(el, { scale: 1.25 }, { scale: 1, duration: 0.9, ease: 'elastic.out(1, 0.4)' });
  }, [fresh]);

  useGSAP(() => {
    if (reducedMotion()) return;
    gsap.from('.slip', { x: -60, opacity: 0, stagger: 0.04, duration: 0.8, delay: 0.25, clearProps: 'all' });
    gsap.from('.floater > span', { opacity: 0, stagger: 0.06, duration: 0.7, delay: 0.6, clearProps: 'opacity' });
  }, []);

  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const box = bath.current!.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  const place = (px: number, py: number): 'water' | 'picture' | 'paper' => {
    const w = water.current!;
    if (px < 0) return 'paper';
    const p = w.layout.picture;
    return Math.hypot(px - p.x, py - p.y) < p.r * 1.25 ? 'picture' : 'water';
  };

  /** Dragging, for paper slips and floating drops alike. A press without a move is a click. */
  const grab = (task: Task, kind: 'slip' | 'float') => (e: ReactPointer) => {
    if (e.button !== 0) return;
    const w = water.current;
    if (!w) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const target = e.currentTarget as HTMLElement;
    let moved = false;
    let lx = startX;
    let ly = startY;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
      if (!moved) {
        moved = true;
        setDrag({ id: task.id, kind });
        document.body.style.userSelect = 'none';
      }
      const [px, py] = local(ev);
      setOver(place(px, py));
      if (kind === 'slip') {
        const g = ghost.current;
        if (g) g.style.transform = `translate3d(${ev.clientX}px, ${ev.clientY}px, 0)`;
      } else {
        const f = w.floats.find((x) => x.id === task.id);
        if (f) {
          f.held = true;
          const [x, y] = w.toUnits(px, py);
          f.vx = (ev.clientX - lx) / 16;
          f.vy = (ev.clientY - ly) / 16;
          f.x = x;
          f.y = y;
        }
      }
      lx = ev.clientX;
      ly = ev.clientY;
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.body.style.userSelect = '';
      const f = w.floats.find((x) => x.id === task.id);
      if (f) {
        f.held = false;
        f.vx = f.vy = 0;
      }
      setDrag(null);
      setOver(null);
      if (!moved) return;
      // The click that follows a drag is not a click.
      target.addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true });
      window.setTimeout(() => target.removeEventListener('click', () => undefined, { capture: true }), 0);
      const [px, py] = local(ev);
      const where = place(px, py);
      if (kind === 'slip' && where === 'water') {
        start(task.id);
        window.setTimeout(() => {
          const g = w.floats.find((x) => x.id === task.id);
          if (g) [g.x, g.y] = w.toUnits(px, py);
        }, 0);
        w.pulse(px, py, 0.6);
        plop(0.7);
      } else if (kind === 'slip' && where === 'picture') {
        say('First into the water. A picture needs proof.', 'warn');
        plop(0.95, 0.4);
      } else if (kind === 'float' && where === 'picture') {
        if (evidenceConfidence(task) < 0.3) deliver(task.id);
        else w.fly([px, py], [w.layout.picture.x, w.layout.picture.y], task.assignees[0]?.member, 0.55, () => deliver(task.id));
        plop(0.5);
      } else if (kind === 'float' && where === 'paper') {
        putBack(task.id);
        plop(0.9, 0.5);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const readPicture = (e: ReactPointer) => {
    const w = water.current;
    if (!w || drag) return;
    const [px, py] = local(e);
    const id = w.pieceAt(px, py);
    setReading(id ? { id, x: px, y: py } : null);
  };
  const piece = reading ? tasks.find((t) => t.id === reading.id) : null;
  const dragged = drag ? tasks.find((t) => t.id === drag.id) : null;

  const add = () => {
    if (!draft.trim()) return;
    addTask(draft.trim(), draftFor, 3);
    setDraft('');
    setAdding(false);
    plop(0.4);
  };

  return (
    <div className="board" data-drag={drag?.kind} data-over={over}>
      <section className="paper" data-tour="todo" aria-label="To do">
        <header>
          <h2>To do</h2>
          <span>{todo.length}</span>
          <button type="button" className="plus" aria-label="Add a task" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            +
          </button>
        </header>
        {adding && (
          <form
            className="draft"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="What has to be done?" aria-label="Task title" />
            <div>
              {people.map((p) => (
                <button key={p.id} type="button" aria-pressed={draftFor === p.id} aria-label={p.first} style={{ '--c': p.hex } as React.CSSProperties} onClick={() => setDraftFor(draftFor === p.id ? null : p.id)}>
                  <i />
                </button>
              ))}
              <button type="submit" className="draft-go" disabled={!draft.trim()}>
                Add
              </button>
            </div>
          </form>
        )}
        {tasks.length === 0 && !adding ? (
          <Empty title={tr('empty.boardTitle')} line={tr('empty.boardLine')} act={tr('empty.boardAct')} onAct={() => setAdding(true)} color={HEX.verm} />
        ) : (
          <ul>
            {todo.map((t) => (
              <Slip key={t.id} task={t} risky={risk.has(t.id)} onGrab={(task, e) => grab(task, 'slip')(e)} />
            ))}
          </ul>
        )}
        {later.length > 0 && (
          <details>
            <summary>Later, {later.length}</summary>
            <ul>
              {later.map((t) => (
                <Slip key={t.id} task={t} risky={false} onGrab={(task, e) => grab(task, 'slip')(e)} />
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="bath" ref={bath} aria-label="In the water, and proven">
        <canvas ref={canvas} aria-hidden="true" />
        <header className="bath-head" data-tour="water">
          <h2>In the water</h2>
          <p>{floating.length === 0 ? 'Pull a slip in to start it.' : 'Pull a drop into the picture when it is proven.'}</p>
        </header>
        {floating.map((t) => (
          <button
            key={t.id}
            type="button"
            className="floater"
            data-held={drag?.id === t.id}
            data-tour={t.id === 'ATL-36' ? 'floater' : undefined}
            ref={(el) => {
              if (el) labels.current.set(t.id, el);
              else labels.current.delete(t.id);
            }}
            onPointerDown={grab(t, 'float')}
            onClick={() => openTask(t.id)}
            aria-label={`${title(t)}, ${Math.round((t.progress ?? 0) * 100)} percent, due ${shortDate(t.due)}`}
          >
            <i />
            <span>
              <b>{title(t)}</b>
              <small>
                {t.status === 'review' ? 'in review' : `${Math.round((t.progress ?? 0) * 100)}%`}, {t.evidence.length} {t.evidence.length === 1 ? 'proof' : 'proofs'}
                {risk.has(t.id) && <em>at risk</em>}
              </small>
            </span>
          </button>
        ))}
        <div className="picture" data-tour="picture" onPointerMove={readPicture} onPointerLeave={() => setReading(null)} onClick={() => piece && openTask(piece.id)} />
        {piece && reading && (
          <div className="piece" style={{ left: reading.x, top: reading.y }}>
            <b>{title(piece)}</b>
            <span>
              {person(piece.assignees[0]?.member)?.first}, {round1(proveTask(piece).verified)} proven
            </span>
          </div>
        )}
        <div className="proven">
          <p className="proven-sum" data-tour="sum">
            <b>{report.totalVerified.toFixed(1)}</b>
            <span>
              of {round1(report.totalClaimed)} points
              <br />
              are proven
            </span>
          </p>
          <ul onPointerLeave={() => setLit(null)}>
            {byShare.map((m) => (
              <li key={m.member.id}>
                <button
                  type="button"
                  data-off={lit !== null && lit !== m.member.id}
                  onPointerEnter={() => setLit(m.member.id)}
                  onFocus={() => setLit(m.member.id)}
                  onBlur={() => setLit(null)}
                  onClick={() => {
                    setMember(m.member.id);
                    go('report');
                  }}
                >
                  <i style={{ background: person(m.member.id)?.hex ?? HEX.bone }} />
                  {m.member.first}
                  <span>{Math.round(m.share * 100)}%</span>
                </button>
              </li>
            ))}
          </ul>
          {empty.length > 0 && (
            <div className="hollow" data-tour="hollow">
              <p>
                {empty.length} finished {empty.length === 1 ? 'task has' : 'tasks have'} no proof yet
              </p>
              {empty.map((t) => (
                <button key={t.id} type="button" onClick={() => openTask(t.id)} style={{ '--c': person(t.assignees[0]?.member)?.hex ?? HEX.bone } as React.CSSProperties}>
                  <i />
                  {title(t)}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {dragged && drag?.kind === 'slip' && (
        <div className="ghost" ref={ghost}>
          <i style={{ background: person(dragged.assignees[0]?.member)?.hex ?? HEX.bone }} />
          <b>{title(dragged)}</b>
        </div>
      )}
    </div>
  );
}
