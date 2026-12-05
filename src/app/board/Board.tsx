import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { HEX } from '../../brand/palette.ts';
import { daysBetween } from '../../engine/calendar.ts';
import { contributionReport, round1 } from '../../engine/fairproof.ts';
import { alerts, forecast } from '../../engine/fairguard.ts';
import type { Task } from '../../engine/types.ts';
import { formatDay, type Key } from '../../i18n/index.ts';
import { useApp, usePeople, usePerson, useT, useTeam } from '../store.ts';
import { rightsOf, stageOf, type Stage } from '../rights.ts';
import { KalemField, type FieldChange } from '../kalem/KalemField.tsx';
import { Avatar, Badge, Button, EmptyState } from '../ui.tsx';
import './board.css';

export interface TaskDraft {
  title: string | null;
  notes: string | null;
  points: number | null;
  due: string | null;
  note?: string;
}

const isDay = (s: string | null): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
const isTouch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

type Column = 'todo' | 'doing' | 'done';
type Filter = 'all' | 'mine' | 'nobody';

const COLUMN_OF: Record<Stage, Column> = { todo: 'todo', doing: 'doing', handed: 'done', accepted: 'done' };

/** The board's task panel opens on a part of the task: the hand-in, or the check. */
export function openAt(id: string, part?: 'hand' | 'check') {
  useApp.setState({ open: id, openPart: part ?? null });
}

/**
 * The board: every task in one of three columns, To do, Doing and Done, in plain words. A task moves along with its
 * owner (a button on the card, or a drag), and is done only when it is handed in with proof. The forecast's warning
 * sits above the columns, never on top of them.
 */
export function Board() {
  const { tasks, live, go } = useApp();
  const team = useTeam();
  const t = useT();
  const person = usePerson();
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const [over, setOver] = useState<Column | null>(null);
  const [problem, setProblem] = useState('');
  const dragged = useRef<string | null>(null);
  const me = live?.me;
  const composing = useApp((s) => s.composing);
  useEffect(() => {
    if (!composing) return;
    setAdding(true);
    useApp.setState({ composing: false });
  }, [composing]);

  const f = useMemo(() => forecast(team, tasks), [team, tasks]);
  const worst = useMemo(() => alerts(f)[0], [f]);
  const risky = useMemo(() => new Set(f.members.flatMap((m) => m.atRisk)), [f]);
  const report = useMemo(() => contributionReport(team, tasks), [team, tasks]);

  const shown = tasks.filter((x) => (filter === 'mine' ? x.assignees.some((a) => a.member === me) : filter === 'nobody' ? x.assignees.length === 0 && x.status !== 'done' : true));
  const columns: Record<Column, Task[]> = { todo: [], doing: [], done: [] };
  const later: Task[] = [];
  for (const x of shown) {
    if (x.status === 'backlog') later.push(x);
    else columns[COLUMN_OF[stageOf(x)]].push(x);
  }
  columns.todo.sort((a, b) => a.due.localeCompare(b.due));
  columns.doing.sort((a, b) => a.due.localeCompare(b.due));
  columns.done.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  const nothing = tasks.length === 0;

  // A card dropped on a column asks for the same thing its buttons do; done always goes through the hand-in.
  const drop = (column: Column) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = dragged.current ?? e.dataTransfer.getData('text/x-ebru-task');
    dragged.current = null;
    const task = tasks.find((x) => x.id === id);
    if (!task) return;
    const from = COLUMN_OF[stageOf(task)];
    if (from === column) return;
    const rights = rightsOf(task, live);
    const s = useApp.getState();
    const fail = (err: unknown) => setProblem(s.backend ? s.backend.explain(err) : String(err));
    setProblem('');
    if (column === 'done') {
      if (rights.works || rights.claims) openAt(task.id, 'hand');
      else setProblem(t('board.onlyOwners', { title: task.title }));
      return;
    }
    if (from === 'done') {
      if (rights.works) void s.reopen(task.id).catch(fail);
      else setProblem(t('board.onlyOwners', { title: task.title }));
      return;
    }
    if (rights.claims && column === 'doing') {
      void s
        .claim(task.id)
        .then(() => s.start(task.id))
        .catch(fail);
      return;
    }
    if (!rights.works) {
      setProblem(t('board.onlyOwners', { title: task.title }));
      return;
    }
    void (column === 'doing' ? s.start(task.id) : s.putBack(task.id)).catch(fail);
  };

  const zone = (column: Column) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragged.current) return;
      e.preventDefault();
      if (over !== column) setOver(column);
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null);
    },
    onDrop: drop(column),
  });

  const card = (x: Task) => <Card key={x.id} task={x} risky={risky.has(x.id)} onDrag={(id) => (dragged.current = id)} />;

  return (
    <div className="kb scroll">
      <div className="kb-bar">
        <div className="toggles" role="group" aria-label={t('board.filter')}>
          {(['all', 'mine', 'nobody'] as const).map((v) => (
            <button key={v} type="button" className="toggle" aria-pressed={filter === v} onClick={() => setFilter(v)} disabled={!live && v === 'mine'}>
              {t(`board.filter.${v}` as Key)}
            </button>
          ))}
        </div>
        {!live?.archived && (
          <Button small onClick={() => setAdding(true)} disabled={adding}>
            {t('board.newTask')}
          </Button>
        )}
      </div>

      {worst && !nothing && (
        <div className="kb-alert" role="status">
          <i style={{ background: person(worst.member.id)?.hex ?? HEX.saff }} aria-hidden="true" />
          <p>
            <b>{t('board.alert', { name: worst.member.first })}</b> {t('board.alertLoad', { n: Math.round(worst.ratio * 100) })}
          </p>
          <Button tone="secondary" onClick={() => go('guard')}>
            {t('board.alertGo')}
          </Button>
        </div>
      )}

      {problem && (
        <p className="inline-note kb-problem" data-tone="bad" role="alert">
          {problem}
          <button type="button" className="inline-x" aria-label={t('ui.close')} onClick={() => setProblem('')}>
            ×
          </button>
        </p>
      )}

      <div className="kb-cols">
        <section className="kb-col" data-col="todo" data-over={over === 'todo' || undefined} aria-labelledby="col-todo" {...zone('todo')}>
          <header>
            <h2 id="col-todo">{t('board.todo')}</h2>
            <span className="kb-count">{columns.todo.length}</span>
          </header>
          {adding && <Composer onClose={() => setAdding(false)} />}
          {nothing && !adding ? (
            <EmptyState title={t('board.emptyTitle')} line={t('board.emptyLine')} color={HEX.verm}>
              <Button onClick={() => setAdding(true)}>{t('board.addFirst')}</Button>
              {live && (
                <Button tone="secondary" onClick={() => useApp.setState({ kalem: true, kalemTab: 'meeting' })}>
                  {t('board.pasteNotes')}
                </Button>
              )}
            </EmptyState>
          ) : (
            <ul className="kb-list">
              {columns.todo.map(card)}
              {columns.todo.length === 0 && !adding && <li className="kb-hint">{filter === 'all' ? t('board.todoEmpty') : t('board.filterEmpty')}</li>}
            </ul>
          )}
          {later.length > 0 && (
            <details className="kb-later">
              <summary>{t('board.later', { n: later.length })}</summary>
              <ul className="kb-list">{later.map(card)}</ul>
            </details>
          )}
        </section>

        <section className="kb-col" data-col="doing" data-over={over === 'doing' || undefined} aria-labelledby="col-doing" {...zone('doing')}>
          <header>
            <h2 id="col-doing">{t('board.doing')}</h2>
            <span className="kb-count">{columns.doing.length}</span>
          </header>
          <ul className="kb-list">
            {columns.doing.map(card)}
            {columns.doing.length === 0 && <li className="kb-hint">{t('board.doingEmpty')}</li>}
          </ul>
        </section>

        <section className="kb-col" data-col="done" data-over={over === 'done' || undefined} aria-labelledby="col-done" {...zone('done')}>
          <header>
            <h2 id="col-done">{t('board.done')}</h2>
            <span className="kb-count">{columns.done.length}</span>
          </header>
          {report.totalClaimed > 0 && (
            <p className="kb-proven" title={t('board.provenWhy')}>
              <b>{round1(report.totalVerified)}</b> {t('board.provenOf', { n: round1(report.totalClaimed) })}
            </p>
          )}
          <ul className="kb-list">
            {columns.done.map(card)}
            {columns.done.length === 0 && <li className="kb-hint">{t('board.doneEmpty')}</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** One task on the board: what it is, who does it, when it is due, how big it is, its proof, and the next step. */
function Card({ task, risky, onDrag }: { task: Task; risky: boolean; onDrag: (id: string) => void }) {
  const live = useApp((s) => s.live);
  const busy = useApp((s) => Boolean(s.saving[task.id]));
  const lang = useApp((s) => s.lang);
  const team = useTeam();
  const people = usePeople();
  const t = useT();
  const owners = task.assignees.map((a) => people.find((p) => p.id === a.member)).filter((p) => p !== undefined);
  const stage = stageOf(task);
  const rights = rightsOf(task, live);
  const left = daysBetween(team.today, task.due);
  const late = stage !== 'handed' && stage !== 'accepted' && left < 0;
  const s = useApp.getState();
  const fail = (err: unknown) => s.say(s.backend ? s.backend.explain(err) : String(err), 'warn');

  let action: { label: string; run: () => void; tone?: 'primary' | 'secondary' } | null = null;
  if (!live?.archived) {
    if (rights.claims && stage === 'todo') action = { label: t('task.take'), run: () => void s.claim(task.id).catch(fail), tone: 'secondary' };
    else if (rights.works && stage === 'todo') action = { label: t('task.start'), run: () => void s.start(task.id).catch(fail), tone: 'secondary' };
    else if (rights.works && stage === 'doing') action = { label: t('task.handIn'), run: () => openAt(task.id, 'hand') };
    else if (rights.checks && live) action = { label: t('task.check'), run: () => openAt(task.id, 'check') };
  }

  const estimate = task.estimate;
  return (
    <li
      className="kb-card"
      data-stage={stage}
      data-saving={busy || undefined}
      data-late={late || undefined}
      draggable={!busy && !live?.archived}
      onDragStart={(e) => {
        onDrag(task.id);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/x-ebru-task', task.id);
      }}
      style={{ '--c': owners[0]?.hex ?? 'var(--fg-3)' } as React.CSSProperties}
    >
      <button type="button" className="kb-open" onClick={() => openAt(task.id)} aria-label={t('task.open', { title: task.title })} />
      <h3 dir="auto">{task.title}</h3>
      <p className="kb-meta">
        {owners.length ? (
          <span className="kb-who">
            {owners.map((o) => (
              <Avatar key={o.id} person={o} size={22} />
            ))}
            <span>{owners.map((o) => o.first).join(', ')}</span>
          </span>
        ) : (
          <span className="kb-who kb-nobody">{t('task.nobody')}</span>
        )}
        <span className="kb-due" data-late={late || undefined} data-risk={(risky && !late) || undefined}>
          {late ? t('task.late', { n: -left }) : left === 0 ? t('task.today') : formatDay(lang, task.due)}
        </span>
      </p>
      <p className="kb-foot">
        {estimate === 'estimating' ? (
          <Badge tone="info" pulse>
            {t('task.estimating')}
          </Badge>
        ) : estimate === 'failed' || estimate === 'off' ? (
          <Badge tone="warn">{t('task.pickPoints')}</Badge>
        ) : (
          <span className="kb-points" title={t('task.pointsWhy')}>
            {t('task.points', { n: task.points })}
          </span>
        )}
        {task.evidence.length > 0 && (
          <span className="kb-proof" title={t('task.proofCount', { n: task.evidence.length })}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M10.5 4.5 5.8 9.2a1.4 1.4 0 0 0 2 2l5-5a2.8 2.8 0 0 0-4-4l-5.2 5.2a4.2 4.2 0 0 0 6 6l4-4" />
            </svg>
            {task.evidence.length}
          </span>
        )}
        {stage === 'handed' && <Badge tone="warn">{t('task.waitingCheck')}</Badge>}
        {stage === 'accepted' && <Badge tone="good">{t('task.accepted')}</Badge>}
        {stage === 'doing' && task.reviewNote && <Badge tone="bad">{t('task.sentBack')}</Badge>}
        {risky && stage !== 'handed' && stage !== 'accepted' && !late && <Badge tone="warn">{t('task.atRisk')}</Badge>}
      </p>
      {action && (
        <Button small tone={action.tone ?? 'primary'} className="kb-act" busy={busy} onClick={action.run}>
          {action.label}
        </Button>
      )}
      {busy && <span className="kb-saving" role="status" aria-label={t('task.saving')} />}
    </li>
  );
}

/**
 * A new task, written right where it will appear. The button keeps its place and shows it is saving until the server
 * made the task; the task then appears once, and Kalem estimates it. The composer stays open for the next one.
 */
function Composer({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { live, addTask, lang } = useApp();
  const team = useTeam();
  const people = usePeople();
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [points, setPoints] = useState(0);
  const [owner, setOwner] = useState<string | null>(live?.me ?? null);
  const [due, setDue] = useState(team.deadline);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [added, setAdded] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => input.current?.focus(), []);

  const add = async () => {
    const text = title.trim();
    if (!text || busy) return;
    setBusy(true);
    setProblem('');
    try {
      await addTask(text, owner, points, due, notes.trim() || undefined);
      setTitle('');
      setNotes('');
      setPoints(0);
      setAdded(text);
      input.current?.focus();
    } catch (e) {
      const b = useApp.getState().backend;
      setProblem(b ? b.explain(e) : String(e));
    }
    setBusy(false);
  };

  const taskChanges = (d: TaskDraft): FieldChange[] => {
    const out: FieldChange[] = [];
    if (d.title && d.title !== title) out.push({ label: t('board.taskTitle'), was: title || undefined, now: d.title });
    if (d.notes && d.notes !== notes) out.push({ label: t('task.notes'), was: notes || undefined, now: d.notes });
    if (d.points && d.points !== points) out.push({ label: t('task.size'), was: points ? t('task.points', { n: points }) : undefined, now: t('task.points', { n: d.points }) });
    if (isDay(d.due) && d.due !== due) out.push({ label: t('board.due'), was: formatDay(lang, due), now: formatDay(lang, d.due) });
    return out;
  };
  const useTaskDraft = (d: TaskDraft) => {
    if (d.title) setTitle(d.title);
    if (d.notes) setNotes(d.notes);
    if (d.points) setPoints(d.points);
    if (isDay(d.due)) setDue(d.due);
  };

  return (
    <form
      className="kb-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <label className="sr-only" htmlFor="new-task">
        {t('board.taskTitle')}
      </label>
      <textarea
        id="new-task"
        ref={input}
        rows={2}
        dir="auto"
        maxLength={160}
        placeholder={t('board.taskPlaceholder')}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (!isTouch() && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void add();
          } else if (e.key === 'Escape') onClose();
        }}
      />
      {notes && (
        <textarea
          rows={2}
          dir="auto"
          maxLength={4000}
          placeholder={t('task.notesPlaceholder')}
          aria-label={t('task.notes')}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      )}
      {live?.kalemOn && (
        <KalemField<TaskDraft>
          form="task"
          project={live.project}
          field="title"
          values={{ title, notes, due, points }}
          changes={taskChanges}
          onUse={useTaskDraft}
          placeholder={t('kf.taskPlaceholder')}
        />
      )}
      <div className="kb-composer-row">
        <div className="kb-owners" role="radiogroup" aria-label={t('board.who')}>
          {people.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={owner === p.id} title={p.id === live?.me ? t('board.me') : p.first} onClick={() => setOwner(p.id)}>
              <Avatar person={p} size={26} />
              {p.id === live?.me && <span>{t('board.me')}</span>}
            </button>
          ))}
          <button type="button" role="radio" aria-checked={owner === null} onClick={() => setOwner(null)} className="kb-owner-none">
            {t('board.nobody')}
          </button>
        </div>
        <label className="kb-due-pick">
          <span>{t('board.due')}</span>
          <input type="date" value={due} max={team.deadline} onChange={(e) => setDue(e.target.value || team.deadline)} />
        </label>
      </div>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      {added && !problem && (
        <p className="inline-note" data-tone="good" role="status">
          {t('board.added', { title: added })}
        </p>
      )}
      <div className="kb-composer-act">
        <span className="fine">{live ? t('board.kalemEstimates') : t('board.sampleNote', { day: formatDay(lang, team.deadline) })}</span>
        <Button tone="ghost" small onClick={onClose} disabled={busy}>
          {t('board.close')}
        </Button>
        <Button type="submit" small busy={busy} disabled={!title.trim()}>
          {t('board.add')}
        </Button>
      </div>
    </form>
  );
}
