import { useEffect, useRef, useState } from 'react';
import { daysBetween } from '../../engine/calendar.ts';
import { evidenceConfidence, executionFactor, PENDING_THRESHOLD, round1 } from '../../engine/fairproof.ts';
import { cleanSkill, fitFor, MAX_SKILL, MAX_SKILLS, teamSkills } from '../../engine/skills.ts';
import type { Task } from '../../engine/types.ts';
import { formatDay, formatList, plain, type Key } from '../../i18n/index.ts';
import { rightsOf, stageOf } from '../rights.ts';
import { KalemField, type FieldChange } from '../kalem/KalemField.tsx';
import type { TaskDraft } from '../board/Board.tsx';
import { explain, nextPoints, useApp, usePeople, usePerson, useT, useTeam } from '../store.ts';
import { Avatar, Badge, Button, Confirm } from '../ui.tsx';
import { Work } from './Work.tsx';
import './sheet.css';

const POINTS = [1, 2, 3, 5, 8, 13];

function useExplain() {
  return explain;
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
  const work = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!part) return;
    work.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    work.current?.querySelector<HTMLElement>('.work-drop, .work-link input, .work-go button')?.focus({ preventScroll: true });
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
        {live?.kalemOn && (
          <button type="button" className="sheet-kalem" onClick={() => useApp.getState().askKalem(plain(t('task.askKalemQ', { title: task.title })))}>
            <span className="kalem-ask-eye" aria-hidden="true">
              <i />
            </span>
            {t('task.askKalem')}
          </button>
        )}
        <button type="button" className="icon-btn sheet-close" aria-label={t('ui.close')} onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      <Title task={task} steers={rights.steers} />
      {task.reviewNote && stage === 'doing' && (
        <div className="sheet-note" data-tone="bad" role="note">
          <b>{t('task.sentBackBy', { name: person(task.execution.reviewedBy)?.first ?? t('task.teammate') })}</b>
          <p dir="auto">{task.reviewNote}</p>
        </div>
      )}
      <Next task={task} />
      <Work task={task} at={work} />
      <Facts task={task} />
      <Notes task={task} steers={rights.steers} />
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
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              setValue(task.title);
              setProblem('');
              setEditing(true);
            }}
          >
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
            <Button small tone="secondary" className="facts-claim" onClick={() => run(s.claim(task.id))}>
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
        <div className="toggles toggles-even" role="group" aria-label={t('task.size')}>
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

/** What the task asks, in the team's words; editable in place, with Kalem fill support. */
function Notes({ task, steers }: { task: Task; steers: boolean }) {
  const t = useT();
  const { editTask, setPoints, live, lang } = useApp();
  const explain = useExplain();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(task.description ?? '');
  const [pendingTitle, setPendingTitle] = useState<string | null>(null);
  const [pendingDue, setPendingDue] = useState<string | null>(null);
  const [pendingPoints, setPendingPoints] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const isDay = (s: string | null): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));

  if (!editing) {
    if (!task.description && !steers) return null;
    return (
      <section className="sheet-notes">
        {task.description ? <p dir="auto">{task.description}</p> : <p className="quiet">{t('task.noNotes')}</p>}
        {steers && !live?.archived && (
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              setValue(task.description ?? '');
              setPendingTitle(null);
              setPendingDue(null);
              setPendingPoints(null);
              setProblem('');
              setEditing(true);
            }}
          >
            {task.description ? t('ui.edit') : t('task.addNotes')}
          </button>
        )}
      </section>
    );
  }
  const draftChanges = (d: TaskDraft): FieldChange[] => {
    const out: FieldChange[] = [];
    if (d.title && d.title !== (pendingTitle ?? task.title)) out.push({ label: t('board.taskTitle'), was: task.title, now: d.title });
    if (d.notes && d.notes !== value) out.push({ label: t('task.notes'), was: value || undefined, now: d.notes });
    if (d.points && d.points !== (pendingPoints ?? task.points)) out.push({ label: t('task.size'), was: t('task.points', { n: task.points }), now: t('task.points', { n: d.points }) });
    if (isDay(d.due) && d.due !== (pendingDue ?? task.due)) out.push({ label: t('task.due'), was: formatDay(lang, task.due), now: formatDay(lang, d.due) });
    return out;
  };
  const useDraft = (d: TaskDraft) => {
    if (d.notes) setValue(d.notes);
    if (d.title) setPendingTitle(d.title);
    if (isDay(d.due)) setPendingDue(d.due);
    if (d.points) setPendingPoints(d.points);
  };
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await editTask(task.id, {
        notes: value.trim(),
        ...(pendingTitle ? { title: pendingTitle } : {}),
        ...(pendingDue ? { due: pendingDue } : {}),
      });
      if (pendingPoints && pendingPoints !== task.points) setPoints(task.id, pendingPoints);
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
      {live?.kalemOn && (
        <KalemField<TaskDraft>
          form="task"
          project={live.project}
          field="notes"
          values={{ title: pendingTitle ?? task.title, notes: value, due: pendingDue ?? task.due, points: pendingPoints ?? task.points }}
          changes={draftChanges}
          onUse={useDraft}
          placeholder={t('kf.taskPlaceholder')}
        />
      )}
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
/** The four steps every task goes through, where this one is, and the one next step for the person looking. */
const STEPS = ['todo', 'doing', 'handed', 'accepted'] as const;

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
  const at = STEPS.indexOf(stage);
  return (
    <div className="sheet-next">
      <ol className="flow" aria-label={t('flow.label')}>
        {STEPS.map((step, i) => (
          <li key={step} data-state={i < at || stage === 'accepted' ? 'done' : i === at ? 'now' : undefined} aria-current={i === at ? 'step' : undefined}>
            <i aria-hidden="true">{i < at || stage === 'accepted' ? '✓' : i + 1}</i>
            <span>{t(`flow.${step}` as Key)}</span>
          </li>
        ))}
      </ol>
      <div className="sheet-next-line">
        <p>{line}</p>
        {action && (
          <Button tone={action.tone ?? 'primary'} small busy={busy} onClick={action.run}>
            {action.label}
          </Button>
        )}
      </div>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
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
