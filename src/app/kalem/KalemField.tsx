import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ASK_LIMITS, type Attachment } from '../../live/kalem.ts';
import { kalem, type FillStep } from '../../live/services.ts';
import type { Key } from '../../i18n/index.ts';
import { readText, UnreadableFile } from '../read.ts';
import { explain, useApp, useT } from '../store.ts';
import { Button } from '../ui.tsx';
import './kalem-field.css';

/** One change Kalem suggests for the form, as the person reads it. */
export interface FieldChange {
  /** The draft's field it comes from: leaving the change out leaves that field as it is. */
  key: string;
  label: string;
  /** What the field holds now, if anything. */
  was?: string;
  now: string | ReactNode;
}

interface Props<D> {
  form: 'project' | 'task' | 'rubric';
  project?: string;
  /** The field the strip sits under, for Kalem to know where the person is. */
  field: string;
  /** The form as it is now. */
  values: Record<string, unknown>;
  /** Turns Kalem's draft into the changes to show; an empty list means Kalem found nothing to change. */
  changes: (draft: D) => FieldChange[];
  /** Puts the chosen part of the draft in place; a promise means it is being saved, and the strip waits for it. */
  onUse: (draft: D) => void | Promise<void>;
  /** Using the draft saves it at once (the rubric), instead of filling a form the person saves. */
  saves?: boolean;
  placeholder?: string;
}

type Picked = Attachment & { id: number; problem?: string };

/** One line of what Kalem is doing while it fills the form. */
interface Line {
  id: string;
  text: string;
  done: boolean;
}

let seq = 0;

/** The fields Kalem writes, as the steps name them; a field not here is not shown as a step. */
const FIELDS: Record<string, Key> = {
  title: 'kf.field.title',
  notes: 'kf.field.notes',
  points: 'kf.field.points',
  due: 'kf.field.due',
  name: 'kf.field.name',
  course: 'kf.field.course',
  description: 'kf.field.description',
  starts: 'kf.field.starts',
  deadline: 'kf.field.deadline',
  tasks: 'kf.field.tasks',
  criteria: 'kf.field.criteria',
  note: 'kf.field.note',
};

/**
 * Kalem inside a form: a line under a field where the person writes what they want ("fill this from the brief", "make
 * it clearer") or drops a file, and Kalem fills this field and the ones that belong with it. While it works, the steps
 * it reports show one by one; then each change shows as before and after, the person keeps the ones they want, and the
 * form changes only on "Use". Nothing is saved until the form is, unless the strip says it saves.
 */
export function KalemField<D extends { note?: string }>({ form, project, field, values, changes, onUse, saves, placeholder }: Props<D>) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState('');
  const [draft, setDraft] = useState<D | null>(null);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [using, setUsing] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const uid = useId();

  //the seconds Kalem has been working, so a long draft never looks stuck
  useEffect(() => {
    if (!busy) return;
    setSeconds(0);
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const ready = files.filter((f) => !f.problem && f.text);
  const reading = files.some((f) => !f.problem && !f.text);
  const canSend = !reading && (text.trim() !== '' || ready.length > 0);
  const number = (n: number) => n.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en');

  const add = async (list: File[]) => {
    if (busy || reading || list.length === 0) return;
    const room = ASK_LIMITS.files - files.length;
    setDraft(null);
    setProblem('');
    if (list.length > room) setProblem(t('kalem.filesMost', { n: ASK_LIMITS.files }));
    const picked = list.slice(0, Math.max(0, room)).map((file) => ({ id: ++seq, file, name: file.name.slice(0, ASK_LIMITS.name) }));
    setFiles((all) => [...all, ...picked.map(({ id, name }) => ({ id, name, text: '' }))]);
    for (const { id, file } of picked) {
      try {
        const words = (await readText(file)).trim();
        setFiles((all) => {
          const remaining = Math.max(0, ASK_LIMITS.text - all.reduce((used, item) => used + item.text.length, 0));
          const kept = words.slice(0, remaining);
          return all.map((x) => (x.id === id ? { ...x, text: kept, problem: kept ? undefined : t(words ? 'kalem.fileFull' : 'kalem.fileEmpty') } : x));
        });
      } catch (e) {
        setFiles((all) => all.map((x) => (x.id === id ? { ...x, problem: t(e instanceof UnreadableFile ? 'kalem.fileKind' : 'kalem.fileUnread') } : x)));
      }
    }
  };

  //each step Kalem reports closes the one before it
  const hear = (step: FillStep) =>
    setLines((all) => {
      const closed = all.map((l) => ({ ...l, done: true }));
      if (step.step === 'read') {
        const text = step.tasks === undefined ? t('kf.step.form') : t('kf.step.board', { tasks: number(step.tasks), people: number(step.people ?? 0) });
        return [...closed.filter((l) => l.id !== 'wait'), { id: 'read', text, done: true }];
      }
      if (step.step === 'write') {
        const key = FIELDS[step.field];
        if (!key) return all;
        const line = { id: `write:${step.field}`, text: t(key, { n: number(step.item ?? 0) }), done: false };
        //a list grows on its own line: "Tasks · 3" becomes "Tasks · 4"
        if (all.at(-1)?.id === line.id) return [...all.slice(0, -1), line];
        return [...closed, line];
      }
      return [...closed, { id: 'check', text: t('kf.step.check'), done: false }];
    });

  const send = async () => {
    if (busy || !canSend) return;
    setBusy(true);
    setProblem('');
    setDraft(null);
    setLines([...(ready.length ? [{ id: 'files', text: t('kf.step.files', { n: number(ready.length) }), done: true }] : []), { id: 'wait', text: t('kf.step.wait'), done: false }]);
    try {
      const out = await kalem.fill<D>({ form, project, values, field, text: text.trim(), files: ready.map(({ name, text: words }) => ({ name, text: words })), lang }, hear);
      setKept(new Set(changes(out.draft).map((c) => c.key)));
      setDraft(out.draft);
    } catch (e) {
      setProblem(explain(e));
    } finally {
      setBusy(false);
      setLines([]);
    }
  };

  const drop = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    void add([...e.dataTransfer.files]);
  };

  const shown = draft ? changes(draft) : [];
  const chosen = shown.filter((c) => kept.has(c.key));
  const clear = () => {
    setDraft(null);
    setText('');
    setFiles([]);
  };
  const use = async () => {
    if (!draft || chosen.length === 0) return;
    //only what the person kept: every other field of the draft stays as the form has it
    const part = { ...draft } as Record<string, unknown>;
    for (const c of shown) if (!kept.has(c.key)) part[c.key] = null;
    const done = onUse(part as D);
    if (!(done instanceof Promise)) return clear();
    setUsing(true);
    setProblem('');
    try {
      await done;
      clear();
    } catch (e) {
      setProblem(explain(e));
    } finally {
      setUsing(false);
    }
  };
  const toggle = (key: string) =>
    setKept((all) => {
      const next = new Set(all);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div
      className="kf"
      data-over={over || undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="kf-row" aria-busy={busy || reading || undefined}>
        <span className="kf-eye" aria-hidden="true">
          <i />
        </span>
        <input
          dir="auto"
          value={text}
          maxLength={2000}
          placeholder={placeholder ?? t('kf.placeholder')}
          aria-label={t('kf.label')}
          onChange={(e) => {
            setText(e.currentTarget.value);
            setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault();
              e.stopPropagation();
              void send();
            }
          }}
          disabled={busy || using}
        />
        <button type="button" className="icon-btn" aria-label={t('kalem.attach')} title={t('kalem.attachHint')} onClick={() => picker.current?.click()} disabled={busy || using || reading || files.length >= ASK_LIMITS.files}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 11.5l-7.6 7.6a5 5 0 01-7-7l8-8a3.4 3.4 0 014.8 4.8l-8 8a1.7 1.7 0 01-2.4-2.4l7.3-7.3" />
          </svg>
        </button>
        <Button type="button" small busy={busy} disabled={!canSend || using} className="kf-send" onClick={() => void send()}>
          {t('kf.go')}
        </Button>
        <input ref={picker} type="file" hidden multiple accept=".pdf,.docx,.txt,.md,.csv" onChange={(e) => {
          const picked = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          void add(picked);
        }} />
      </div>
      {files.length > 0 && (
        <ul className="kf-files">
          {files.map((f) => (
            <li key={f.id} data-problem={f.problem ? true : undefined}>
              <span dir="auto">{f.name}</span>
              <small>{f.problem ?? (f.text ? t('kalem.fileChars', { n: number(f.text.length) }) : t('kalem.fileReading'))}</small>
              <button type="button" className="icon-btn" aria-label={t('kalem.fileRemove')} disabled={busy || using} onClick={() => {
                setFiles((all) => all.filter((x) => x.id !== f.id));
                setDraft(null);
              }}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {busy && (
        <section className="kf-work" aria-live="polite" aria-label={t('kf.working')}>
          <header>
            <b>{t('kf.working')}</b>
            <small>{t('kf.seconds', { n: number(seconds) })}</small>
          </header>
          <ol>
            {lines.map((l) => (
              <li key={l.id} data-done={l.done || undefined}>
                <span className="kf-mark" aria-hidden="true" />
                <span dir="auto">{l.text}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {problem && (
        <p className="kf-problem" role="alert">
          {problem}
        </p>
      )}
      {draft && (
        <section className="kf-draft" aria-live="polite" aria-label={t('kf.draft')}>
          <header>
            <span className="kf-eye" aria-hidden="true">
              <i />
            </span>
            <div>
              <h3>{t('kf.draft')}</h3>
              {draft.note && <p dir="auto">{draft.note}</p>}
            </div>
          </header>
          {shown.length > 0 ? (
            <ul className="kf-changes">
              {shown.map((c) => {
                const on = kept.has(c.key);
                const pick = () => {
                  if (!using) toggle(c.key);
                };
                //a whole change is one checkbox: its content can be a list, which a label cannot hold
                return (
                  <li key={c.key}>
                    <div
                      role="checkbox"
                      className="kf-pick"
                      aria-checked={on}
                      aria-disabled={using || undefined}
                      aria-labelledby={`${uid}-${c.key}`}
                      tabIndex={using ? -1 : 0}
                      onClick={pick}
                      onKeyDown={(e) => {
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          pick();
                        }
                      }}
                    >
                      <span className="kf-tick" aria-hidden="true" />
                      <div className="kf-change">
                        <b id={`${uid}-${c.key}`}>{c.label}</b>
                        {c.was && (
                          <s dir="auto">
                            <span className="sr-only">{t('kf.before')} </span>
                            {c.was}
                          </s>
                        )}
                        <div className="kf-now" dir="auto">
                          {c.was && <span className="sr-only">{t('kf.after')} </span>}
                          {c.now}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="kf-note">{t('kf.nothing')}</p>
          )}
          {shown.length > 0 && <p className="kf-hint">{t(saves ? 'kf.savesNow' : 'kf.notSaved')}</p>}
          <div className="kf-act">
            <Button type="button" tone="secondary" disabled={using} onClick={() => setDraft(null)}>
              {t(shown.length > 0 ? 'kf.discard' : 'kf.close')}
            </Button>
            {shown.length > 0 && (
              <Button type="button" busy={using} disabled={chosen.length === 0} onClick={() => void use()}>
                {chosen.length === shown.length ? t('kf.useAll') : t('kf.useSome', { n: number(chosen.length) })}
              </Button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
