import { useEffect, useRef, useState, type DragEvent } from 'react';
import { daysBetween } from '../../engine/calendar.ts';
import { evidenceConfidence, evidenceStrength, executionFactor, PENDING_THRESHOLD, round1 } from '../../engine/fairproof.ts';
import { cleanSkill, fitFor, MAX_SKILL, MAX_SKILLS, teamSkills } from '../../engine/skills.ts';
import type { Evidence, Task } from '../../engine/types.ts';
import { formatDay, formatList, type Key } from '../../i18n/index.ts';
import { rightsOf, stageOf } from '../rights.ts';
import { nextPoints, useApp, usePeople, usePerson, useT, useTeam } from '../store.ts';
import { Avatar, Badge, Button, Confirm } from '../ui.tsx';
import './sheet.css';

const POINTS = [1, 2, 3, 5, 8, 13];

/** How a piece of proof reads to people: strong, some, or weak, from how much it shows of the task. */
function strengthOf(e: Evidence): 'strong' | 'some' | 'weak' {
  const s = evidenceStrength(e);
  return s >= 0.7 ? 'strong' : s >= 0.4 ? 'some' : 'weak';
}

function useExplain() {
  return (e: unknown) => {
    const b = useApp.getState().backend;
    return b ? b.explain(e) : e instanceof Error ? e.message : String(e);
  };
}

/**
 * The task, beside the board (never on top of it): what it is, who does it and by when, how big it is and why, its
 * proof with what Kalem saw in each piece, and the one next step for the person looking: take it, start it, hand it
 * in with proof, or check a teammate's work.
 */
export function TaskSheet() {
  const { open, tasks, openTask } = useApp();
  const task = tasks.find((t) => t.id === open) ?? null;
  const t = useT();
  return (
    <aside className="sheet" data-on={task !== null} aria-hidden={task === null} aria-label={task?.title ?? t('task.panel')}>
      {task && <Sheet key={task.id} task={task} onClose={() => openTask(null)} />}
    </aside>
  );
}

function Sheet({ task, onClose }: { task: Task; onClose: () => void }) {
  const live = useApp((s) => s.live);
  const part = useApp((s) => s.openPart);
  const busy = useApp((s) => Boolean(s.saving[task.id]));
  const t = useT();
  const person = usePerson();
  const stage = stageOf(task);
  const rights = rightsOf(task, live);
  const owners = task.assignees.map((a) => person(a.member)).filter((p) => p !== undefined);
  const hand = useRef<HTMLElement>(null);
  const check = useRef<HTMLElement>(null);

  useEffect(() => {
    const target = part === 'hand' ? hand.current : part === 'check' ? check.current : null;
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    target?.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
  }, [part]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target as HTMLElement).closest('input, textarea, [role="alertdialog"]') && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="sheet-in" style={{ '--c': owners[0]?.hex ?? 'var(--fg-3)' } as React.CSSProperties}>
      <header className="sheet-head">
        <StageBadge task={task} />
        {busy && <span className="sheet-saving">{t('task.saving')}</span>}
        <button type="button" className="sheet-close" aria-label={t('ui.close')} onClick={onClose}>
          ×
        </button>
      </header>
      <Title task={task} steers={rights.steers} />
      {task.reviewNote && stage === 'doing' && (
        <div className="sheet-note" data-tone="bad" role="note">
          <b>{t('task.sentBackBy', { name: person(task.execution.reviewedBy)?.first ?? t('task.teammate') })}</b>
          <p dir="auto">{task.reviewNote}</p>
        </div>
      )}
      <Facts task={task} />
      <Notes task={task} steers={rights.steers} />

      <Next task={task} />

      {(stage === 'doing' || stage === 'todo') && rights.works && !live?.archived && (
        <section ref={hand} className="sheet-section" aria-labelledby="hand-title">
          <HandIn task={task} />
        </section>
      )}
      {stage === 'handed' && rights.checks && live && (
        <section ref={check} className="sheet-section" aria-labelledby="check-title">
          <CheckWork task={task} />
        </section>
      )}

      <section className="sheet-section" aria-labelledby="proof-title">
        <h3 id="proof-title">{t('proof.title', { n: task.evidence.length })}</h3>
        {task.evidence.length === 0 ? <p className="quiet">{rights.works ? t('proof.noneMine') : t('proof.none')}</p> : <ProofList task={task} />}
      </section>

      <HowItCounts task={task} />
      <Danger task={task} steers={rights.steers || task.createdBy === live?.me} onRemoved={onClose} />
    </div>
  );
}

/** Where the task stands, in one badge. */
function StageBadge({ task }: { task: Task }) {
  const t = useT();
  const stage = stageOf(task);
  const tone = stage === 'accepted' ? 'good' : stage === 'handed' ? 'warn' : stage === 'doing' ? 'info' : 'plain';
  return <Badge tone={tone}>{t(`stage.${stage}` as Key)}</Badge>;
}

/** The title; those who shape the task can rename it in place. */
function Title({ task, steers }: { task: Task; steers: boolean }) {
  const t = useT();
  const { editTask } = useApp();
  const explain = useExplain();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(task.title);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (!editing) {
    return (
      <div className="sheet-title">
        <h2 dir="auto">{task.title}</h2>
        {steers && (
          <button type="button" className="text-btn" onClick={() => setEditing(true)}>
            {t('ui.edit')}
          </button>
        )}
      </div>
    );
  }
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await editTask(task.id, { title: value.trim() });
      setEditing(false);
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
  };
  return (
    <form
      className="sheet-edit"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <input autoFocus dir="auto" maxLength={160} value={value} onChange={(e) => setValue(e.target.value)} aria-label={t('board.taskTitle')} />
      {problem && <small className="field-problem">{problem}</small>}
      <div className="sheet-edit-act">
        <Button tone="ghost" small onClick={() => setEditing(false)} disabled={busy}>
          {t('new.cancel')}
        </Button>
        <Button type="submit" small busy={busy} disabled={!value.trim()}>
          {t('ui.save')}
        </Button>
      </div>
    </form>
  );
}

/** Who, when, how big: each one changeable right here by those allowed to. */
function Facts({ task }: { task: Task }) {
  const t = useT();
  const live = useApp((s) => s.live);
  const lang = useApp((s) => s.lang);
  const team = useTeam();
  const people = usePeople();
  const person = usePerson();
  const explain = useExplain();
  const rights = rightsOf(task, live);
  const stage = stageOf(task);
  const [problem, setProblem] = useState('');
  const [editingDue, setEditingDue] = useState(false);
  const left = daysBetween(team.today, task.due);
  const owner = task.assignees[0]?.member ?? '';
  const run = (job: Promise<unknown>) => {
    setProblem('');
    job.catch((e) => setProblem(explain(e)));
  };
  const s = useApp.getState();
  const creator = person(task.createdBy);
  return (
    <dl className="facts">
      <div>
        <dt>{t('task.who')}</dt>
        <dd>
          {rights.steers && stage !== 'handed' && stage !== 'accepted' && !live?.archived ? (
            <select value={owner} onChange={(e) => run(s.give(task.id, e.target.value || null))} aria-label={t('task.who')}>
              <option value="">{t('task.nobody')}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === live?.me ? t('task.meName', { name: p.first }) : p.first}
                </option>
              ))}
            </select>
          ) : task.assignees.length ? (
            <span className="facts-who">
              {task.assignees.map((a) => {
                const p = person(a.member);
                return p ? (
                  <span key={a.member}>
                    <Avatar person={p} size={22} /> {p.first}
                  </span>
                ) : null;
              })}
            </span>
          ) : (
            <span className="quiet">{t('task.nobody')}</span>
          )}
          {rights.claims && !rights.steers && !live?.archived && (
            <Button small tone="secondary" onClick={() => run(s.claim(task.id))}>
              {t('task.take')}
            </Button>
          )}
        </dd>
      </div>
      <div>
        <dt>{t('task.due')}</dt>
        <dd>
          {editingDue ? (
            <input
              type="date"
              autoFocus
              defaultValue={task.due}
              max={team.deadline}
              onBlur={() => setEditingDue(false)}
              onChange={(e) => {
                if (!e.target.value) return;
                setEditingDue(false);
                run(s.editTask(task.id, { due: e.target.value }));
              }}
            />
          ) : (
            <>
              <span data-late={(left < 0 && stage !== 'handed' && stage !== 'accepted') || undefined}>
                {formatDay(lang, task.due)}
                {stage !== 'handed' && stage !== 'accepted' && <small> · {left < 0 ? t('task.late', { n: -left }) : left === 0 ? t('task.today') : t('task.inDays', { n: left })}</small>}
              </span>
              {rights.steers && stage !== 'handed' && stage !== 'accepted' && !live?.archived && (
                <button type="button" className="text-btn" onClick={() => setEditingDue(true)}>
                  {t('ui.change')}
                </button>
              )}
            </>
          )}
        </dd>
      </div>
      <div className="facts-size">
        <dt>{t('task.size')}</dt>
        <dd>
          <Size task={task} />
        </dd>
      </div>
      <SkillsFact task={task} steers={rights.steers} />
      {creator && (
        <div>
          <dt>{t('task.madeBy')}</dt>
          <dd>{creator.first}</dd>
        </div>
      )}
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
    </dl>
  );
}

/**
 * What the task needs, in the team's words, and who on the team can do it or is learning it. Those who shape the task
 * change it here: the team's skills to pick from, and another one when none fits.
 */
function SkillsFact({ task, steers }: { task: Task; steers: boolean }) {
  const t = useT();
  const live = useApp((s) => s.live);
  const lang = useApp((s) => s.lang);
  const tasks = useApp((s) => s.tasks);
  const setTaskSkills = useApp((s) => s.setTaskSkills);
  const team = useTeam();
  const explain = useExplain();
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>(task.skills);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const fit = fitFor(team, task);
  const locked = live?.archived || task.status === 'done';
  const names = (list: { first: string }[]) => formatList(lang, list.map((m) => m.first));

  if (!editing) {
    return (
      <div className="facts-skills">
        <dt>{t('task.skills')}</dt>
        <dd>
          {task.skills.length ? (
            <span className="chips">
              {task.skills.map((s) => (
                <span key={s} className="chip" dir="auto">
                  {s}
                </span>
              ))}
            </span>
          ) : (
            <span className="quiet">{t('task.noSkills')}</span>
          )}
          {steers && !locked && (
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                setPicked(task.skills);
                setProblem('');
                setEditing(true);
              }}
            >
              {t('ui.change')}
            </button>
          )}
          {task.skills.length > 0 && (
            <small className="facts-fit">
              {fit.can.length ? t('task.skillsWho', { names: names(fit.can) }) : t('task.skillsNobody')}
              {fit.learning.length > 0 && ` · ${t('task.skillsLearning', { names: names(fit.learning) })}`}
            </small>
          )}
        </dd>
      </div>
    );
  }

  const words = [...new Set([...teamSkills(team.members, tasks), ...picked])];
  const toggle = (s: string) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));
  const add = () => {
    const s = cleanSkill(word);
    if (!s) return;
    if ([...s].length > MAX_SKILL) {
      setProblem(t('skills.tooLong', { n: MAX_SKILL }));
      return;
    }
    setProblem('');
    setWord('');
    if (!picked.includes(s)) setPicked((p) => [...p, s]);
  };
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await setTaskSkills(task.id, picked);
      setEditing(false);
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
  };
  return (
    <div className="facts-skills">
      <dt>{t('task.skills')}</dt>
      <dd>
        <form
          className="skills-edit"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <p className="field-label">{t('task.skillsPick')}</p>
          {words.length > 0 && (
            <div className="toggles" role="group" aria-label={t('task.skillsPick')}>
              {words.map((s) => (
                <button key={s} type="button" className="toggle" aria-pressed={picked.includes(s)} disabled={busy} onClick={() => toggle(s)}>
                  <span dir="auto">{s}</span>
                </button>
              ))}
            </div>
          )}
          <span className="skills-edit-add">
            <input
              dir="auto"
              value={word}
              placeholder={t('task.skillsAdd')}
              aria-label={t('task.skillsAdd')}
              disabled={busy}
              onChange={(e) => setWord(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                add();
              }}
            />
            <Button tone="secondary" small disabled={busy || !cleanSkill(word)} onClick={add}>
              {t('skills.addButton')}
            </Button>
          </span>
          {picked.length > MAX_SKILLS && <small className="field-problem">{t('skills.tooMany', { n: MAX_SKILLS })}</small>}
          {problem && <small className="field-problem">{problem}</small>}
          <span className="sheet-edit-act">
            <Button tone="ghost" small onClick={() => setEditing(false)} disabled={busy}>
              {t('new.cancel')}
            </Button>
            <Button type="submit" small busy={busy} disabled={picked.length > MAX_SKILLS}>
              {t('ui.save')}
            </Button>
          </span>
        </form>
      </dd>
    </div>
  );
}

/** How big the task is: Kalem's estimate (or that it is estimating), and the team's say over it. */
function Size({ task }: { task: Task }) {
  const t = useT();
  const live = useApp((s) => s.live);
  const setPoints = useApp((s) => s.setPoints);
  const e = task.estimate;
  const locked = live?.archived || task.status === 'done';
  if (e === 'estimating') {
    return (
      <span className="size-wait" role="status">
        <i aria-hidden="true" /> {t('effort.estimating')}
      </span>
    );
  }
  if (e === 'failed' || e === 'off') {
    return (
      <div className="size-pick">
        <p className="quiet">{t(e === 'failed' ? 'effort.failed' : 'effort.off')}</p>
        <div className="toggles" role="group" aria-label={t('task.size')}>
          {POINTS.map((n) => (
            <button key={n} type="button" className="toggle" disabled={locked} onClick={() => setPoints(task.id, n)}>
              {n}
            </button>
          ))}
        </div>
      </div>
    );
  }
  const level = typeof e === 'object' ? (Math.min(5, Math.max(1, e.difficulty)) as 1 | 2 | 3 | 4 | 5) : null;
  return (
    <div className="size">
      <p className="size-line">
        <b>{t('task.points', { n: task.points })}</b>
        {level && (
          <>
            <span className="size-dots" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((n) => (
                <i key={n} data-on={n <= level || undefined} />
              ))}
            </span>
            <span>{t(`effort.level${level}` as Key)}</span>
          </>
        )}
      </p>
      {typeof e === 'object' && (
        <div className="size-why" dir="auto">
          {e.hours[1] > 0 && <p>{t('effort.hours', { low: round1(e.hours[0]), high: round1(e.hours[1]) })}</p>}
          {e.why && <p>{e.why}</p>}
          {e.split && <p className="size-split">{t('effort.split', { how: e.split })}</p>}
          <small>{t(`effort.sure.${e.confidence}` as Key)}</small>
        </div>
      )}
      {!locked && (
        <p className="size-fix">
          <span>{t('task.sizeFix')}</span>
          <button type="button" className="text-btn" disabled={task.points <= 1} onClick={() => setPoints(task.id, nextPoints(task.points - 1, false))}>
            {t('task.smaller')}
          </button>
          <button type="button" className="text-btn" disabled={task.points >= 13} onClick={() => setPoints(task.id, nextPoints(task.points + 1, true))}>
            {t('task.bigger')}
          </button>
        </p>
      )}
    </div>
  );
}

/** What the task asks, in the team's words; editable in place. */
function Notes({ task, steers }: { task: Task; steers: boolean }) {
  const t = useT();
  const { editTask, live } = useApp();
  const explain = useExplain();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(task.description ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (!editing) {
    if (!task.description && !steers) return null;
    return (
      <section className="sheet-notes">
        {task.description ? <p dir="auto">{task.description}</p> : <p className="quiet">{t('task.noNotes')}</p>}
        {steers && !live?.archived && (
          <button type="button" className="text-btn" onClick={() => setEditing(true)}>
            {task.description ? t('ui.edit') : t('task.addNotes')}
          </button>
        )}
      </section>
    );
  }
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await editTask(task.id, { notes: value.trim() });
      setEditing(false);
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
  };
  return (
    <form
      className="sheet-edit"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <textarea autoFocus dir="auto" rows={4} maxLength={4000} value={value} onChange={(e) => setValue(e.target.value)} aria-label={t('task.notes')} placeholder={t('task.notesPlaceholder')} />
      {problem && <small className="field-problem">{problem}</small>}
      <div className="sheet-edit-act">
        <Button tone="ghost" small onClick={() => setEditing(false)} disabled={busy}>
          {t('new.cancel')}
        </Button>
        <Button type="submit" small busy={busy}>
          {t('ui.save')}
        </Button>
      </div>
    </form>
  );
}

/** The one next step for the person looking, in a sentence and a button. */
function Next({ task }: { task: Task }) {
  const t = useT();
  const live = useApp((s) => s.live);
  const busy = useApp((s) => Boolean(s.saving[task.id]));
  const person = usePerson();
  const explain = useExplain();
  const rights = rightsOf(task, live);
  const stage = stageOf(task);
  const [problem, setProblem] = useState('');
  const s = useApp.getState();
  const run = (job: Promise<unknown>) => {
    setProblem('');
    job.catch((e) => setProblem(explain(e)));
  };
  if (live?.archived) return <p className="sheet-next quiet">{t('live.archived')}</p>;

  let line = '';
  let action: { label: string; run: () => void; tone?: 'primary' | 'secondary' } | null = null;
  const owner = person(task.assignees[0]?.member)?.first ?? '';
  if (rights.claims && stage === 'todo') {
    line = t('next.claim');
    action = { label: t('task.take'), run: () => run(s.claim(task.id)) };
  } else if (stage === 'todo') {
    line = rights.works ? t('next.start') : t('next.waitStart', { name: owner });
    if (rights.works) action = { label: t('task.start'), run: () => run(s.start(task.id)), tone: 'secondary' };
  } else if (stage === 'doing') {
    line = rights.works ? t('next.handIn') : t('next.waitHand', { name: owner });
  } else if (stage === 'handed') {
    line = rights.works ? t('next.waitCheck') : rights.checks ? t('next.check', { name: owner }) : t('next.waitCheck');
    if (rights.works) action = { label: t('task.reopen'), run: () => run(s.reopen(task.id)), tone: 'secondary' };
  } else {
    line = t('next.accepted', { name: person(task.execution.reviewedBy)?.first ?? t('task.teammate') });
  }
  return (
    <div className="sheet-next">
      <p>{line}</p>
      {action && (
        <Button tone={action.tone ?? 'primary'} busy={busy} onClick={action.run}>
          {action.label}
        </Button>
      )}
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

interface Upload {
  id: number;
  name: string;
  percent: number;
  state: 'sending' | 'failed';
  problem?: string;
}

let uploads = 0;

/**
 * Handing the work in, right here: add a file or a link that shows it (each upload shows its own progress), then hand
 * it in. The button waits for at least one piece of proof, and says so.
 */
function HandIn({ task }: { task: Task }) {
  const t = useT();
  const { addFile, addLink, deliver } = useApp();
  const busy = useApp((s) => Boolean(s.saving[task.id]));
  const explain = useExplain();
  const [sending, setSending] = useState<Upload[]>([]);
  const [link, setLink] = useState('');
  const [linking, setLinking] = useState(false);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState('');
  const [handing, setHanding] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const has = task.evidence.length > 0;
  const uploading = sending.some((u) => u.state === 'sending');

  const send = (files: File[]) => {
    setProblem('');
    for (const f of files) {
      const id = ++uploads;
      setSending((list) => [...list, { id, name: f.name, percent: 0, state: 'sending' }]);
      addFile(task.id, f, (percent) => setSending((list) => list.map((u) => (u.id === id ? { ...u, percent } : u))))
        .then(() => setSending((list) => list.filter((u) => u.id !== id)))
        .catch((e) => setSending((list) => list.map((u) => (u.id === id ? { ...u, state: 'failed', problem: explain(e) } : u))));
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    send([...e.dataTransfer.files]);
  };
  const addTheLink = async () => {
    setLinking(true);
    setProblem('');
    try {
      await addLink(task.id, link.trim());
      setLink('');
    } catch (e) {
      setProblem(explain(e));
    }
    setLinking(false);
  };
  const handIn = async () => {
    setHanding(true);
    setProblem('');
    try {
      await deliver(task.id);
    } catch (e) {
      setProblem(explain(e));
    }
    setHanding(false);
  };

  return (
    <>
      <h3 id="hand-title">{t('hand.title')}</h3>
      <p className="section-lead">{t('hand.lead')}</p>
      <div
        className="drop"
        data-tour="dropzone"
        data-over={over || undefined}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes('Files')) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <button type="button" className="drop-pick" onClick={() => file.current?.click()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" />
          </svg>
          <span>
            <b>{t('hand.choose')}</b> {t('hand.orDrop')}
          </span>
          <small>{t('hand.kinds')}</small>
        </button>
        <input
          ref={file}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            send([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      {sending.length > 0 && (
        <ul className="uploads">
          {sending.map((u) => (
            <li key={u.id} data-state={u.state}>
              <span className="uploads-name">{u.name}</span>
              {u.state === 'sending' ? (
                <span className="uploads-bar" role="progressbar" aria-valuenow={Math.round(u.percent)} aria-valuemin={0} aria-valuemax={100} aria-label={t('hand.uploading', { name: u.name })}>
                  <i style={{ width: `${Math.max(4, u.percent)}%` }} />
                </span>
              ) : (
                <>
                  <small className="field-problem">{u.problem}</small>
                  <button type="button" className="text-btn" onClick={() => setSending((list) => list.filter((x) => x.id !== u.id))}>
                    {t('ui.dismiss')}
                  </button>
                </>
              )}
              {u.state === 'sending' && <small>{u.percent >= 100 ? t('hand.saving') : `${Math.round(u.percent)}%`}</small>}
            </li>
          ))}
        </ul>
      )}
      <form
        className="link-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim()) void addTheLink();
        }}
      >
        <input dir="ltr" inputMode="url" placeholder={t('hand.link')} aria-label={t('hand.linkLabel')} value={link} onChange={(e) => setLink(e.target.value)} />
        <Button type="submit" tone="secondary" small busy={linking} disabled={!link.trim()}>
          {t('hand.addLink')}
        </Button>
      </form>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      <div className="hand-go">
        <Button data-tour="deliver" busy={handing || busy} disabled={!has || uploading} onClick={() => void handIn()}>
          {t('hand.go')}
        </Button>
        <span className="quiet">{uploading ? t('hand.waitUpload') : has ? t('hand.ready') : t('hand.needProof')}</span>
      </div>
    </>
  );
}

/** A teammate checks handed-in work: accept it, or send it back saying what to change. */
function CheckWork({ task }: { task: Task }) {
  const t = useT();
  const check = useApp((s) => s.check);
  const person = usePerson();
  const explain = useExplain();
  const [mode, setMode] = useState<'ask' | 'back'>('ask');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'accept' | 'back'>('');
  const [problem, setProblem] = useState('');
  const owner = person(task.assignees[0]?.member)?.first ?? t('task.teammate');
  const reading = task.evidence.some((e) => e.seen === 'reading');
  const run = async (accept: boolean) => {
    setBusy(accept ? 'accept' : 'back');
    setProblem('');
    try {
      await check(task.id, accept, accept ? '' : note.trim());
    } catch (e) {
      setProblem(explain(e));
      setBusy('');
    }
  };
  return (
    <>
      <h3 id="check-title">{t('check.title', { name: owner })}</h3>
      <p className="section-lead">{t('check.lead')}</p>
      {reading && <p className="inline-note" data-tone="plain">{t('check.reading')}</p>}
      {mode === 'ask' ? (
        <div className="check-act">
          <Button busy={busy === 'accept'} disabled={busy !== ''} onClick={() => void run(true)}>
            {t('check.accept')}
          </Button>
          <Button tone="secondary" disabled={busy !== ''} onClick={() => setMode('back')}>
            {t('check.sendBack')}
          </Button>
        </div>
      ) : (
        <form
          className="check-back"
          onSubmit={(e) => {
            e.preventDefault();
            void run(false);
          }}
        >
          <label className="field">
            <span className="field-label">{t('check.whatToChange')}</span>
            <textarea autoFocus dir="auto" rows={3} maxLength={500} required value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('check.placeholder')} />
          </label>
          <div className="check-act">
            <Button tone="ghost" onClick={() => setMode('ask')} disabled={busy !== ''}>
              {t('new.cancel')}
            </Button>
            <Button type="submit" tone="danger" busy={busy === 'back'} disabled={!note.trim()}>
              {t('check.sendBackGo')}
            </Button>
          </div>
        </form>
      )}
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/** Every piece of proof: what it is, who added it, and what Kalem saw in it (or that it is still reading it). */
function ProofList({ task }: { task: Task }) {
  const t = useT();
  const live = useApp((s) => s.live);
  const removeEvidence = useApp((s) => s.removeEvidence);
  const person = usePerson();
  const explain = useExplain();
  const [asking, setAsking] = useState<Evidence | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const remove = async () => {
    if (!asking) return;
    setBusy(true);
    setProblem('');
    try {
      await removeEvidence(task.id, asking.id);
      setAsking(null);
    } catch (e) {
      setProblem(explain(e));
      setAsking(null);
    }
    setBusy(false);
  };
  const href = (e: Evidence) => {
    if (e.url) return e.url;
    const b = useApp.getState().backend;
    return e.file && b ? b.fileUrl(e.file) : undefined;
  };
  return (
    <>
      <ul className="proofs">
        {task.evidence.map((e) => {
          const by = person(e.author);
          const link = href(e);
          const mine = live ? e.author === live.me : true;
          return (
            <li key={e.id} className="proof">
              <div className="proof-head">
                <span className="proof-kind">{t(`kind.${e.kind}` as Key)}</span>
                {link ? (
                  <a href={link} target="_blank" rel="noopener noreferrer" dir="auto">
                    {e.title}
                  </a>
                ) : (
                  <b dir="auto">{e.title}</b>
                )}
                {mine && !task.execution.accepted && !live?.archived && (
                  <button type="button" className="proof-x" aria-label={t('proof.remove', { title: e.title })} onClick={() => setAsking(e)}>
                    ×
                  </button>
                )}
              </div>
              <small className="proof-by">{t('proof.by', { name: by?.first ?? t('task.teammate'), day: e.at })}</small>
              <Seen e={e} />
            </li>
          );
        })}
      </ul>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      {asking && <Confirm title={t('proof.removeTitle')} body={t('proof.removeBody', { title: asking.title })} yes={t('proof.removeYes')} no={t('new.cancel')} danger busy={busy} onYes={() => void remove()} onNo={() => setAsking(null)} />}
    </>
  );
}

/** What Kalem saw in a piece of proof, in plain words, or why it has not. */
function Seen({ e }: { e: Evidence }) {
  const t = useT();
  const seen = e.seen;
  if (!seen) return null;
  if (seen === 'reading') {
    return (
      <p className="seen seen-reading" role="status">
        <i aria-hidden="true" /> {t('proof.reading')}
      </p>
    );
  }
  if ('unread' in seen) return <p className="seen seen-unread">{t(`proof.unread.${seen.unread}` as Key)}</p>;
  const strength = strengthOf(e);
  return (
    <div className="seen" data-strength={strength} dir="auto">
      <p className="seen-verdict">
        <Badge tone={strength === 'strong' ? 'good' : strength === 'some' ? 'warn' : 'bad'}>{t(`proof.strength.${strength}` as Key)}</Badge>
        <span>{seen.summary}</span>
      </p>
      {seen.shows.length > 0 && (
        <ul className="seen-list" data-kind="shows" aria-label={t('proof.shows')}>
          {seen.shows.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      {seen.missing.length > 0 && (
        <ul className="seen-list" data-kind="missing" aria-label={t('proof.missing')}>
          {seen.missing.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      <small>{t(`proof.read.${seen.how}` as Key)}</small>
    </div>
  );
}

/** How the task counts for its owners, in one plain line and the sum behind it. */
function HowItCounts({ task }: { task: Task }) {
  const t = useT();
  const stage = stageOf(task);
  const confidence = evidenceConfidence(task);
  const would = executionFactor({ ...task, status: 'done' });
  const counts = confidence >= PENDING_THRESHOLD ? task.points * confidence * would : 0;
  return (
    <details className="sheet-section counts">
      <summary>{t('count.title')}</summary>
      <p>
        {stage === 'todo' || stage === 'doing'
          ? t('count.notYet', { points: task.points })
          : counts > 0
            ? t('count.now', { n: round1(counts), points: task.points })
            : t('count.weak')}
      </p>
      <p className="counts-sum">
        <span>
          {task.points} {t('count.points')}
        </span>
        <i>×</i>
        <span>
          {Math.round(confidence * 100)}% {t('count.proof')}
        </span>
        <i>×</i>
        <span>
          {Math.round(would * 100)}% {t('count.check')}
        </span>
        <i>=</i>
        <b>{round1(counts)}</b>
      </p>
      <small>{t('count.why')}</small>
    </details>
  );
}

/** Removing the task, for those who may; confirmed first. */
function Danger({ task, steers, onRemoved }: { task: Task; steers: boolean; onRemoved: () => void }) {
  const t = useT();
  const live = useApp((s) => s.live);
  const removeTask = useApp((s) => s.removeTask);
  const explain = useExplain();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (!steers || task.execution.accepted || live?.archived) return null;
  return (
    <div className="sheet-danger">
      <button type="button" className="text-btn" data-danger onClick={() => setAsking(true)}>
        {t('task.remove')}
      </button>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      {asking && (
        <Confirm
          title={t('task.removeTitle')}
          body={t('task.removeBody', { title: task.title })}
          yes={t('task.remove')}
          no={t('new.cancel')}
          danger
          busy={busy}
          onYes={() => {
            setBusy(true);
            removeTask(task.id)
              .then(() => {
                setAsking(false);
                onRemoved();
              })
              .catch((e) => {
                setProblem(explain(e));
                setAsking(false);
              })
              .finally(() => setBusy(false));
          }}
          onNo={() => setAsking(false)}
        />
      )}
    </div>
  );
}
