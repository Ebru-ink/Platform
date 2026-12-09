import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { HEX } from '../../brand/palette.ts';
import { evidenceConfidence } from '../../engine/fairproof.ts';
import { forecast } from '../../engine/fairguard.ts';
import { checkRubric, makeCriterion, parseRubric, type Criterion } from '../../engine/rubric.ts';
import type { Task } from '../../engine/types.ts';
import { plain } from '../../i18n/index.ts';
import { gsap, rise, useGSAP } from '../motion.ts';
import { useApp, useT, useTeam } from '../store.ts';
import { KalemField, type FieldChange } from '../kalem/KalemField.tsx';
import { CriteriaList } from '../kalem/DraftLists.tsx';
import { Button, EmptyState } from '../ui.tsx';
import { readText, UnreadableFile } from '../read.ts';
import './rubric.css';

interface RubricDraft {
  name: string | null;
  criteria: { name: string; marks: number; asks: string }[] | null;
  note?: string;
}

type T = ReturnType<typeof useT>;

/** How far a task the rubric still misses is, in the open language. */
function whyMissing(t: T, task: Task | undefined): string {
  if (!task) return '';
  if (task.status === 'done') return t('rubric.whyDone');
  if (evidenceConfidence(task) > 0) return t('rubric.whySome');
  return task.status === 'todo' ? t('rubric.whyTodo') : t('rubric.whyDoing');
}

/** The first task a criterion asks for; a criterion ebru knows no first step for starts with its own name. */
function firstStep(t: T, c: Criterion): string {
  return c.start === `Start: ${c.name}` ? plain(t('rubric.start', { name: c.name })) : c.start;
}

/**
 * The teacher's rubric beside the board: each criterion with its marks and how much of the work it asks for is already
 * proven, and, for the one picked, what was found and what is still missing. Plain HTML, read from the saved rubric.
 */
export function Rubric() {
  const { tasks, rubric, setRubric, openTask, addTask, say, backend } = useApp();
  const liveProject = useApp((s) => s.live);
  const realProject = liveProject !== null;
  const [adding, setAdding] = useState(false);
  const tr = useT();
  const team = useTeam();
  const root = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState(0);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');

  const checks = useMemo(() => checkRubric(rubric.criteria, tasks), [rubric, tasks]);
  const has = rubric.criteria.length > 0;
  const total = rubric.criteria.reduce((s, c) => s + c.marks, 0);
  const live = rubric.criteria.filter((c) => c.live).reduce((s, c) => s + c.marks, 0);
  const found = checks.reduce((s, c) => s + c.criterion.marks * c.cover, 0);
  const missing = checks.filter((c) => !c.criterion.live && c.cover === 0).length;
  const current = checks[Math.min(picked, checks.length - 1)];
  const helper = useMemo(() => [...forecast(team, tasks).members].sort((a, b) => a.load - b.load)[0], [team, tasks]);

  useEffect(() => setPicked(0), [rubric.name, rubric.criteria]);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      rise(q('.page-title')[0], 0.2);
      const from = document.documentElement.dir === 'rtl' ? '100% 50%' : '0% 50%';
      gsap.from(q('.rb-fill'), { scaleX: 0, transformOrigin: from, stagger: 0.05, duration: 0.9, delay: 0.15, ease: 'expo.out', clearProps: 'transform' });
    },
    { scope: root, dependencies: [has] },
  );

  /** The rubric is kept only once the server has it; until then the button that sent it shows that it works. */
  const take = async (name: string, raw: string) => {
    const criteria = parseRubric(raw);
    if (criteria.length < 2) {
      setError(tr('rubric.noCriteria', { name }));
      setPasting(true);
      return;
    }
    setError(null);
    try {
      await setRubric(name, criteria);
    } catch (e) {
      setError(backend ? backend.explain(e) : tr('error.generic'));
      return;
    }
    setPasting(false);
    setText('');
    say(tr('rubric.found', { n: criteria.length, marks: criteria.reduce((s, c) => s + c.marks, 0) }), 'good');
  };
  const load = async (f: File) => {
    setBusy(f.name);
    setError(null);
    try {
      await take(f.name.replace(/\.[^.]+$/, ''), await readText(f));
    } catch (e) {
      setError(tr(e instanceof UnreadableFile ? e.key : 'rubric.unreadable'));
    } finally {
      setBusy(null);
    }
  };
  const addFirst = async (c: Criterion) => {
    if (adding || !helper) return;
    setAdding(true);
    try {
      //a real project lets Kalem size the new task; the sample gives it the usual three points
      await addTask(firstStep(tr, c), helper.member.id, realProject ? 0 : 3);
      say(tr('rubric.added', { name: helper.member.first }), 'good');
    } catch (e) {
      say(backend ? backend.explain(e) : tr('error.generic'), 'warn');
    } finally {
      setAdding(false);
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) void load(f);
  };

  const rubricChanges = (d: RubricDraft): FieldChange[] => {
    const out: FieldChange[] = [];
    if (d.name && d.name !== rubric.name) out.push({ key: 'name', label: tr('kf.rubricName'), was: rubric.name || undefined, now: d.name });
    if (d.criteria?.length) {
      out.push({
        key: 'criteria',
        label: tr('kf.criteria', { n: d.criteria.length }),
        was: rubric.criteria.length ? rubric.criteria.map((c) => `${c.name} (${c.marks})`).join(' · ') : undefined,
        now: <CriteriaList criteria={d.criteria} />,
      });
    }
    return out;
  };
  //using the draft saves the rubric for the team; the strip waits for the save and shows a failure where it happened
  const useRubricDraft = async (d: RubricDraft) => {
    const nextCriteria = d.criteria?.length ? d.criteria.map((c, i) => makeCriterion(c.name, c.marks, c.asks, i)) : rubric.criteria;
    if (!nextCriteria.length) return;
    const nextName = d.name || rubric.name || tr('rubric.pasted');
    setError(null);
    await setRubric(nextName, nextCriteria);
    say(tr('rubric.found', { n: nextCriteria.length, marks: nextCriteria.reduce((s, c) => s + c.marks, 0) }), 'good');
  };

  const loaders = (
    <div className="rb-actions" data-tour="upload">
      <Button busy={busy !== null && !pasting} disabled={busy !== null} onClick={() => file.current?.click()}>
        {has ? tr('rubric.replace') : tr('rubric.upload')}
      </Button>
      <Button tone="secondary" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
        {tr('rubric.pasteIt')}
      </Button>
    </div>
  );

  return (
    <div
      className="rb scroll"
      ref={root}
      data-over={over}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setOver(false);
      }}
      onDrop={onDrop}
    >
      <div className="page">
        <header className="page-head">
          <div>
            <p className="eyebrow">{tr('room.rubric')}</p>
            <h1 className="page-title">{tr('rubric.title')}</h1>
            <p className="page-lead">{has ? tr('rubric.lead') : tr('rubric.leadNone')}</p>
          </div>
        </header>
        {has && loaders}
        <input
          ref={file}
          type="file"
          accept=".pdf,.docx,.txt,.md,.csv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            //the same file can be chosen again after a fix
            e.target.value = '';
            if (f) void load(f);
          }}
        />
        {error && (
          <p className="inline-note rb-error" data-tone="bad" role="alert">
            {error}
          </p>
        )}
        {liveProject?.kalemOn && !liveProject.archived && (
          <div className="rb-kalem">
            <KalemField<RubricDraft>
              form="rubric"
              project={liveProject.project}
              field="rubric"
              values={{ name: rubric.name, criteria: rubric.criteria.map((c) => ({ name: c.name, marks: c.marks, asks: c.asks })) }}
              changes={rubricChanges}
              onUse={useRubricDraft}
              saves
              placeholder={tr('kf.rubricPlaceholder')}
            />
          </div>
        )}
        {pasting && (
          <form
            className="card section rb-pasted"
            onSubmit={(e) => {
              e.preventDefault();
              setBusy(tr('rubric.pasted'));
              void take(tr('rubric.pasted'), text).finally(() => setBusy(null));
            }}
          >
            <label htmlFor="rb-text">{tr('rubric.textLabel')}</label>
            <textarea id="rb-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('rubric.placeholder')} rows={6} dir="auto" />
            <p className="rb-hint">{tr('rubric.pasteHint')}</p>
            <div className="rb-pasted-act">
              <Button tone="ghost" type="button" onClick={() => setPasting(false)}>
                {tr('new.cancel')}
              </Button>
              <Button type="submit" busy={busy !== null && pasting} disabled={!text.trim() || busy !== null}>
                {tr('rubric.read')}
              </Button>
            </div>
          </form>
        )}

        {!has ? (
          !pasting && (
            <EmptyState title={tr('empty.rubricTitle')} line={tr('empty.rubricLine')} color={HEX.bone}>
              {loaders}
              <small className="rb-local">{tr('rubric.local')}</small>
            </EmptyState>
          )
        ) : (
          <>
            <dl className="stats">
              <div>
                <dt>{tr('rubric.statMarks')}</dt>
                <dd>
                  {total}
                  <small>{tr('rubric.statCriteria', { n: rubric.criteria.length })}</small>
                </dd>
              </div>
              <div>
                <dt>{tr('rubric.statProven')}</dt>
                <dd data-tone={total - live > 0 && found >= (total - live) * 0.8 ? 'good' : undefined}>
                  {found.toFixed(1)}
                  <small>{tr('rubric.statOf', { n: total - live })}</small>
                </dd>
              </div>
              <div>
                <dt>{tr('rubric.statNothing')}</dt>
                <dd data-tone={missing ? 'warn' : 'good'}>{missing}</dd>
              </div>
              {live > 0 && (
                <div>
                  <dt>{tr('rubric.statLive')}</dt>
                  <dd>{live}</dd>
                </div>
              )}
            </dl>
            <div className="rb-grid">
              <section className="card rb-list" aria-label={rubric.name} data-tour="stencil">
                <header className="rb-list-head">
                  <b dir="auto">{rubric.name}</b>
                  <span>{tr('rubric.summary', { n: rubric.criteria.length, marks: total })}</span>
                </header>
                <ul>
                  {checks.map((c, i) => (
                    <li key={c.criterion.id}>
                      <button type="button" aria-pressed={picked === i} className="rb-row" onClick={() => setPicked(i)}>
                        <span className="rb-name" dir="auto">
                          {c.criterion.name}
                        </span>
                        <span className="rb-marks">{tr('rubric.marks', { n: c.criterion.marks })}</span>
                        {c.criterion.live ? (
                          <span className="rb-live">{tr('rubric.live')}</span>
                        ) : (
                          <span className="rb-track" aria-hidden="true">
                            <i className="rb-fill" style={{ width: `${Math.max(c.cover * 100, c.cover > 0 ? 3 : 0)}%` }} />
                          </span>
                        )}
                        <span className="rb-cover" data-none={!c.criterion.live && c.cover === 0 ? true : undefined}>
                          {c.criterion.live ? '' : `${Math.round(c.cover * 100)}%`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              {current && (
                <section className="card rb-detail" key={current.criterion.id} aria-live="polite">
                  <header>
                    <p className="rb-detail-marks">{tr('rubric.marks', { n: current.criterion.marks })}</p>
                    <h2 dir="auto">{current.criterion.name}</h2>
                    <p dir="auto">{current.criterion.live ? tr('rubric.liveLine') : current.criterion.asks || tr('rubric.matched')}</p>
                  </header>
                  <div className="rb-part">
                    <h3>{tr('rubric.foundTitle')}</h3>
                    {current.found.length ? (
                      <ul>
                        {current.found.slice(0, 5).map((f) => (
                          <li key={f.id}>
                            <button type="button" onClick={() => openTask(f.id)}>
                              <i data-full />
                              <span>{f.title.replace(' — ', ', ')}</span>
                              <em>{tr('rubric.provenPoints', { n: f.proven.toFixed(1) })}</em>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>{current.criterion.live ? tr('rubric.lookNone') : tr('rubric.none')}</p>
                    )}
                  </div>
                  <div className="rb-part">
                    <h3>{tr('rubric.missing')}</h3>
                    {current.missing.length ? (
                      <ul>
                        {current.missing.slice(0, 5).map((f) => (
                          <li key={f.id}>
                            <button type="button" onClick={() => openTask(f.id)}>
                              <i />
                              <span>{f.title.replace(' — ', ', ')}</span>
                              <em>{whyMissing(tr, tasks.find((x) => x.id === f.id))}</em>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : current.criterion.live ? (
                      <p>{tr('rubric.notBefore')}</p>
                    ) : current.found.length ? (
                      <p>{tr('rubric.allProven')}</p>
                    ) : helper ? (
                      <div className="rb-add">
                        <p>{tr('rubric.addFor', { task: firstStep(tr, current.criterion), name: helper.member.first, n: Math.round(helper.load * 100) })}</p>
                        <Button small busy={adding} onClick={() => void addFirst(current.criterion)}>
                          {tr('rubric.addIt', { name: helper.member.first })}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </div>
      <div className="rb-drop" aria-hidden="true">
        <p>{tr('rubric.drop')}</p>
      </div>
    </div>
  );
}
