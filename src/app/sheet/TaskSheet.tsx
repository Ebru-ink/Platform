import { useEffect, useRef, useState, type DragEvent } from 'react';
import { HEX } from '../../brand/palette.ts';
import { shortDate } from '../../engine/calendar.ts';
import { EVIDENCE_LABEL, EVIDENCE_WEIGHT, evidenceConfidence, executionFactor, PENDING_THRESHOLD, round1 } from '../../engine/fairproof.ts';
import type { Evidence, Task } from '../../engine/types.ts';
import { plop } from '../../site/ui/sound.ts';
import { gsap, reducedMotion } from '../motion.ts';
import { nextPoints, useApp, usePeople, usePerson, useT } from '../store.ts';
import './sheet.css';

/** What Kalem saw in a piece of proof: a summary, what it shows, what the task asks that it does not, and how it read it. */
function Seen({ seen }: { seen: NonNullable<Evidence['seen']> }) {
  const t = useT();
  if (seen === 'reading') {
    return (
      <p className="proof-seen" data-reading>
        <i aria-hidden="true" /> {t('live.judging')}
      </p>
    );
  }
  return (
    <div className="proof-seen" dir="auto">
      <p>{seen.summary}</p>
      {seen.shows.length > 0 && (
        <p>
          <b>{t('proof.shows')}:</b> {seen.shows.join(' · ')}
        </p>
      )}
      {seen.missing.length > 0 && (
        <p data-missing>
          <b>{t('proof.missing')}:</b> {seen.missing.join(' · ')}
        </p>
      )}
      <small>{t(`proof.read.${seen.how}`)}</small>
    </div>
  );
}

/** Kalem's estimate of a task in a real project: how hard (apart from how long), the hours it means, and why. */
function Estimate({ task }: { task: Task }) {
  const t = useT();
  const e = task.estimate;
  if (!e) return null;
  if (e === 'estimating') {
    return (
      <p className="estimate" data-waiting role="status">
        <i aria-hidden="true" /> {t('effort.estimating')}
      </p>
    );
  }
  if (e === 'failed') return <p className="estimate fine">{t('effort.failed')}</p>;
  const level = Math.min(5, Math.max(1, e.difficulty)) as 1 | 2 | 3 | 4 | 5;
  return (
    <div className="estimate" dir="auto">
      <p className="estimate-head">
        <span className="estimate-dots" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((n) => (
            <i key={n} data-on={n <= level || undefined} />
          ))}
        </span>
        <b>{t(`effort.level${level}`)}</b>
        <span>{t('effort.difficulty', { n: level })}</span>
      </p>
      {e.hours[1] > 0 && <p>{t('effort.hours', { low: round1(e.hours[0]), high: round1(e.hours[1]) })}</p>}
      {e.why && <p>{e.why}</p>}
      {e.split && <p data-split>{t('effort.split', { how: e.split })}</p>}
      <small>{t(`effort.sure.${e.confidence}`)}</small>
    </div>
  );
}

function Roll({ value, digits }: { value: number; digits: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef({ v: value });
  useEffect(() => {
    const tween = gsap.to(shown.current, {
      v: value,
      duration: reducedMotion() ? 0 : 0.8,
      ease: 'power3.out',
      onUpdate: () => {
        if (ref.current) ref.current.textContent = shown.current.v.toFixed(digits);
      },
    });
    return () => void tween.kill();
  }, [value, digits]);
  return <span ref={ref}>{value.toFixed(digits)}</span>;
}

/** Where a score comes from, and where it can be changed. */
export function TaskSheet() {
  const { open, tasks, openTask } = useApp();
  const task = tasks.find((t) => t.id === open) ?? null;
  const shown = useRef<Task | null>(null);
  if (task) shown.current = task;
  const t = shown.current;
  return (
    <>
      <div className="veil" data-on={task !== null} onClick={() => openTask(null)} />
      <aside className="sheet" data-on={task !== null} aria-hidden={task === null} aria-label={t?.title}>
        {t && <Sheet key={t.id} task={task ?? t} />}
      </aside>
    </>
  );
}

function Sheet({ task }: { task: Task }) {
  const { openTask, start, progress, deliver, give, addFile, addLink, removeEvidence, review, accept, setPoints, live } = useApp();
  const people = usePeople();
  const person = usePerson();
  const t = useT();
  const [over, setOver] = useState(false);
  const [link, setLink] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const owners = task.assignees.map((a) => person(a.member)).filter((p) => p !== undefined);
  const main = owners[0];
  const confidence = evidenceConfidence(task);
  const would = executionFactor({ ...task, status: 'done' });
  const done = task.status === 'done';
  const enough = confidence >= PENDING_THRESHOLD;
  const proven = enough ? task.points * confidence * would : 0;

  const addFiles = (files: File[]) => {
    files.forEach((f) => addFile(task.id, f));
    if (files.length) plop(0.35);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    addFiles([...e.dataTransfer.files]);
  };
  const mine = live ? task.assignees.some((a) => a.member === live.me) : false;
  const reviewer = person(task.execution.reviewedBy);

  return (
    <div className="sheet-in" style={{ '--c': main?.hex ?? HEX.bone } as React.CSSProperties}>
      <header>
        <div className="sheet-who">
          {owners.length ? owners.map((o) => <img key={o.id} src={o.portrait} alt={o.name} />) : <i />}
          <p>
            <b>{owners.length ? owners.map((o) => o.first).join(' and ') : 'Nobody yet'}</b>
            due {shortDate(task.due)}
          </p>
        </div>
        <button type="button" className="sheet-close" aria-label="Close" onClick={() => openTask(null)}>
          ×
        </button>
      </header>
      <h2>{task.title.replace(' — ', ', ')}</h2>
      {task.description && <p className="sheet-about">{task.description}</p>}

      <dl className="sum" data-tour="equation">
        <div>
          <dd>
            <Roll value={task.points} digits={0} />
          </dd>
          <dt>difficulty</dt>
        </div>
        <i>×</i>
        <div>
          <dd>
            <Roll value={confidence} digits={2} />
          </dd>
          <dt>evidence</dt>
        </div>
        <i>×</i>
        <div>
          <dd>
            <Roll value={would} digits={2} />
          </dd>
          <dt>delivered</dt>
        </div>
        <i>=</i>
        <div className="sum-total">
          <dd>
            <Roll value={proven} digits={1} />
          </dd>
          <dt>{done ? 'proven' : 'if delivered now'}</dt>
        </div>
      </dl>
      <div className="fill" aria-hidden="true">
        <i style={{ width: `${Math.min(100, confidence * 100)}%` }} />
        <u style={{ left: `${PENDING_THRESHOLD * 100}%` }} data-ok={enough} />
      </div>
      <p className="sum-note">{enough ? 'Enough proof to count.' : `Below ${PENDING_THRESHOLD.toFixed(2)} the claim stays empty.`}</p>

      <section>
        <h3>Evidence</h3>
        <ul className="proofs">
          {task.evidence.map((e) => (
            <li key={e.id}>
              <i style={{ '--w': EVIDENCE_WEIGHT[e.kind] * e.relevance } as React.CSSProperties} />
              <span>
                <b>{e.title.split(' · ')[0]}</b>
                <small>
                  {EVIDENCE_LABEL[e.kind]}, {e.source}
                </small>
                {e.seen && <Seen seen={e.seen} />}
              </span>
              <em>{(EVIDENCE_WEIGHT[e.kind] * e.relevance).toFixed(2)}</em>
              <button
                type="button"
                aria-label={`Remove ${e.title}`}
                onClick={() => {
                  removeEvidence(task.id, e.id);
                  plop(0.8, 0.5);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <div
          className="dropzone"
          data-over={over}
          data-tour="dropzone"
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <button type="button" onClick={() => file.current?.click()}>
            Drop a file here, or <u>choose one</u>
          </button>
          <input
            ref={file}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!link.trim()) return;
              addLink(task.id, link.trim());
              plop(0.35);
              setLink('');
            }}
          >
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="or paste a link" aria-label="Link to evidence" />
            <button type="submit" disabled={!link.trim()}>
              Add
            </button>
          </form>
        </div>
        <p className="fine">{live ? 'Files are shared with your team only. Kalem reads each new proof and weighs it.' : 'Only the name is read, and only in this browser.'}</p>
      </section>

      {live && done && (
        <section>
          <h3>{t('live.review')}</h3>
          <div className="delivered">
            {task.execution.accepted && reviewer ? (
              <p className="fine">{t('live.acceptedBy', { name: reviewer.first })}</p>
            ) : mine ? (
              <p className="fine">{t('live.waitingReview')} {t('live.reviewOwn')}</p>
            ) : (
              <div className="chips" role="group" aria-label={t('live.review')}>
                <button type="button" style={{ '--c': HEX.teal } as React.CSSProperties} onClick={() => accept(task.id, true)}>
                  <i />
                  {t('live.accept')}
                </button>
                <button type="button" style={{ '--c': HEX.verm } as React.CSSProperties} onClick={() => accept(task.id, false)}>
                  <i />
                  {t('live.sendBack')}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {!live && (
      <section>
        <h3>Delivered</h3>
        <div className="delivered">
          <div className="chips" role="group" aria-label="Reviewed by">
            <span>Reviewed by</span>
            {people
              .filter((p) => !task.assignees.some((a) => a.member === p.id))
              .map((p) => (
                <button key={p.id} type="button" aria-pressed={task.execution.reviewedBy === p.id} style={{ '--c': p.hex } as React.CSSProperties} onClick={() => review(task.id, task.execution.reviewedBy === p.id ? null : p.id)}>
                  <i />
                  {p.first}
                </button>
              ))}
          </div>
          <label className="switch">
            <input type="checkbox" checked={Boolean(task.execution.accepted)} onChange={(e) => accept(task.id, e.target.checked)} />
            <i />
            Accepted by the team
          </label>
        </div>
      </section>
      )}

      <section>
        <h3>Difficulty</h3>
        <Estimate task={task} />
        {task.difficulty?.length ? (
          <ul className="factors">
            {task.difficulty.map((d) => (
              <li key={d.label}>
                <span>{d.label}</span>
                <b>{d.value}</b>
              </li>
            ))}
          </ul>
        ) : task.estimate ? null : (
          <p className="fine">Estimated from the title, the skills and similar tasks in the past.</p>
        )}
        <div className="correct">
          <span>The estimate is</span>
          <button type="button" onClick={() => setPoints(task.id, nextPoints(task.points - 1, false))}>
            too high
          </button>
          <button type="button" onClick={() => setPoints(task.id, nextPoints(task.points + 1, true))}>
            too low
          </button>
        </div>
      </section>

      {!done && (
        <section>
          <h3>Who does it</h3>
          <div className="chips" role="group" aria-label="Owner">
            {people.map((p) => {
              const on = task.assignees.some((a) => a.member === p.id);
              return (
                <button key={p.id} type="button" aria-pressed={on} style={{ '--c': p.hex } as React.CSSProperties} onClick={() => !(on && task.assignees.length === 1) && give(task.id, p.id)}>
                  <i />
                  {p.first}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {!done && (
        <footer>
          {task.status === 'todo' || task.status === 'backlog' ? (
            <button
              type="button"
              className="primary"
              onClick={() => {
                start(task.id);
                plop(0.7);
                openTask(null);
              }}
            >
              Start it
            </button>
          ) : (
            <>
              <label className="range">
                <span>{Math.round((task.progress ?? 0) * 100)}% done</span>
                <input type="range" min="0" max="100" value={Math.round((task.progress ?? 0) * 100)} onChange={(e) => progress(task.id, Number(e.target.value) / 100)} />
              </label>
              <button
                type="button"
                className="primary"
                data-tour="deliver"
                onClick={() => {
                  if (deliver(task.id)) openTask(null);
                }}
              >
                Into the picture
              </button>
            </>
          )}
        </footer>
      )}
      {done && (
        <p className="sheet-done">
          Finished {shortDate(task.completedAt ?? task.due)}. {enough ? `${round1(proven)} of ${task.points} points are proven.` : 'Claimed, but nothing is proven yet.'}
        </p>
      )}
    </div>
  );
}
