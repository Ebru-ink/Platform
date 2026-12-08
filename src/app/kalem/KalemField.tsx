import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ASK_LIMITS, type Attachment } from '../../live/kalem.ts';
import { kalem } from '../../live/services.ts';
import { readText, UnreadableFile } from '../read.ts';
import { explain, useApp, useT } from '../store.ts';
import { Button } from '../ui.tsx';
import './kalem-field.css';

/** One change Kalem suggests for the form, as the person reads it. */
export interface FieldChange {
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
  /** Writes the draft into the form (nothing is saved until the person saves the form). */
  onUse: (draft: D) => void;
  placeholder?: string;
}

type Picked = Attachment & { id: number; problem?: string };

let seq = 0;

/**
 * Kalem inside a form: a line under a field where the person writes what they want ("fill this from the brief", "make
 * it clearer") or drops a file, and Kalem fills this field and the ones that belong with it. What it would change is
 * shown right there, the form changes only on "Use", and nothing is saved until the form is.
 */
export function KalemField<D extends { note?: string }>({ form, project, field, values, changes, onUse, placeholder }: Props<D>) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [draft, setDraft] = useState<D | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const ready = files.filter((f) => !f.problem && f.text);
  const reading = files.some((f) => !f.problem && !f.text);
  const canSend = !reading && (text.trim() !== '' || ready.length > 0);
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

  const send = async () => {
    if (busy || !canSend) return;
    setBusy(true);
    setProblem('');
    setDraft(null);
    try {
      const out = await kalem.fill<D>({ form, project, values, field, text: text.trim(), files: ready.map(({ name, text: words }) => ({ name, text: words })), lang });
      setDraft(out.draft);
    } catch (e) {
      setProblem(explain(e));
    } finally {
      setBusy(false);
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
          disabled={busy}
        />
        <button type="button" className="icon-btn" aria-label={t('kalem.attach')} title={t('kalem.attachHint')} onClick={() => picker.current?.click()} disabled={busy || reading || files.length >= ASK_LIMITS.files}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 11.5l-7.6 7.6a5 5 0 01-7-7l8-8a3.4 3.4 0 014.8 4.8l-8 8a1.7 1.7 0 01-2.4-2.4l7.3-7.3" />
          </svg>
        </button>
        <Button type="button" small busy={busy} disabled={!canSend} className="kf-send" onClick={() => void send()}>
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
              <small>{f.problem ?? (f.text ? t('kalem.fileChars', { n: f.text.length.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en') }) : t('kalem.fileReading'))}</small>
              <button type="button" className="icon-btn" aria-label={t('kalem.fileRemove')} disabled={busy} onClick={() => {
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
      {problem && (
        <p className="kf-problem" role="alert">
          {problem}
        </p>
      )}
      {draft && (
        <section className="kf-draft" aria-live="polite">
          {draft.note && <p className="kf-note">{draft.note}</p>}
          {shown.length > 0 ? (
            <dl className="kf-changes">
              {shown.map((c) => (
                <div key={c.label}>
                  <dt>{c.label}</dt>
                  <dd>
                    {c.was && <s dir="auto">{c.was}</s>}
                    <span dir="auto">{c.now}</span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="kf-note">{t('kf.nothing')}</p>
          )}
          <div className="kf-act">
            <Button type="button" tone="secondary" onClick={() => setDraft(null)}>
              {t('kf.skip')}
            </Button>
            {shown.length > 0 && (
              <Button
                type="button"
                onClick={() => {
                  onUse(draft);
                  setDraft(null);
                  setText('');
                  setFiles([]);
                }}
              >
                {t('kf.use')}
              </Button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
