import { useRef, useState, type DragEvent, type Ref } from 'react';
import { evidenceStrength } from '../../engine/fairproof.ts';
import type { Evidence, Task } from '../../engine/types.ts';
import { formatDay, formatList, type Key } from '../../i18n/index.ts';
import { rightsOf, stageOf } from '../rights.ts';
import { explain, useApp, usePerson, useT } from '../store.ts';
import { Badge, Button, Confirm } from '../ui.tsx';
import { useUploads, type Upload } from './uploads.ts';

/** Below this share of the task shown, handing in asks first, naming what Kalem did not find. */
const ASK_BELOW = 0.7;

type Mode = 'hand' | 'check' | 'view';

/** How a piece of proof reads to people: strong, some, or weak, from how much it shows of the task. */
export function strengthOf(e: Evidence): 'strong' | 'some' | 'weak' {
  const s = evidenceStrength(e);
  return s >= 0.7 ? 'strong' : s >= 0.4 ? 'some' : 'weak';
}

/**
 * The work, in one card, the same for everybody: the pieces that show it, Kalem's check of all of them together, and
 * the one thing to do with it. Whoever does the task adds files (several at once, or dropped anywhere on the card) and
 * links, then hands it in; a teammate who did not work on it accepts it or sends it back; everybody else reads it.
 */
export function Work({ task, at }: { task: Task; at?: Ref<HTMLElement> }) {
  const t = useT();
  const live = useApp((s) => s.live);
  const person = usePerson();
  const add = useUploads((s) => s.add);
  const all = useUploads((s) => s.list);
  const uploads = all.filter((u) => u.task === task.id);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const rights = rightsOf(task, live);
  const stage = stageOf(task);
  const mode: Mode = (stage === 'todo' || stage === 'doing') && rights.works && !live?.archived ? 'hand' : stage === 'handed' && rights.checks && live ? 'check' : 'view';
  const owner = person(task.assignees[0]?.member)?.first ?? t('task.teammate');
  const empty = task.evidence.length === 0 && uploads.length === 0;

  if (mode === 'view' && empty) return null;
  const send = (files: File[]) => files.length && add(task.id, files, { tooBig: t('work.tooBig'), kind: t('work.kind') });
  const drag = (e: DragEvent, on: boolean) => {
    if (mode !== 'hand' || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    setOver(on);
  };

  return (
    <section
      ref={at}
      className="work"
      aria-labelledby="work-title"
      data-over={over || undefined}
      data-tour={mode === 'hand' ? 'dropzone' : undefined}
      onDragOver={(e) => drag(e, true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => {
        if (mode !== 'hand') return;
        e.preventDefault();
        setOver(false);
        send([...e.dataTransfer.files]);
      }}
    >
      <header className="work-head">
        <h3 id="work-title">{mode === 'check' ? t('check.title', { name: owner }) : rights.works ? t('work.mine') : t('work.theirs')}</h3>
        <span className="work-state" data-stage={stage}>
          {t(`work.state.${stage === 'todo' ? 'doing' : stage}` as Key)}
        </span>
      </header>

      {empty && mode === 'hand' ? (
        <button type="button" className="work-drop" onClick={() => picker.current?.click()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" />
          </svg>
          <span>
            <b>{t('work.dropTitle')}</b>
            <small>{t('work.kinds')}</small>
          </span>
        </button>
      ) : (
        <ul className="pieces" aria-label={t('work.pieces', { n: task.evidence.length })}>
          {task.evidence.map((e) => (
            <Piece key={e.id} task={task} e={e} />
          ))}
          {uploads.map((u) => (
            <Sending key={u.id} u={u} />
          ))}
        </ul>
      )}

      {mode === 'hand' && <Adding task={task} empty={empty} onPick={() => picker.current?.click()} />}
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept={PICKABLE}
        onChange={(e) => {
          send([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />

      <Together task={task} />

      {mode === 'hand' && <HandIn task={task} uploading={uploads.some((u) => u.state !== 'failed')} />}
      {mode === 'check' && <Check task={task} />}
      {over && (
        <p className="work-over" aria-hidden="true">
          {t('work.dropNow')}
        </p>
      )}
    </section>
  );
}

const PICKABLE = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.heic,.svg,.txt,.md,.csv,.docx,.pptx,.xlsx,.odt,.odp,.ods,.zip,.mp4,.mov,.mp3,.m4a,.fig,.sketch,.ipynb,.json';

/** Adding more: files (several at once) or a link, typed in place. */
function Adding({ task, empty, onPick }: { task: Task; empty: boolean; onPick: () => void }) {
  const t = useT();
  const addLink = useApp((s) => s.addLink);
  const [linking, setLinking] = useState(empty);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await addLink(task.id, link.trim());
      setLink('');
      if (!empty) setLinking(false);
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
  };
  return (
    <div className="work-add">
      {linking || empty ? (
        <form
          className="work-link"
          onSubmit={(e) => {
            e.preventDefault();
            if (link.trim()) void save();
          }}
        >
          <input dir="ltr" inputMode="url" autoFocus={!empty} placeholder={t('hand.link')} aria-label={t('hand.linkLabel')} value={link} onChange={(e) => setLink(e.target.value)} />
          <Button type="submit" tone="secondary" small busy={busy} disabled={!link.trim()}>
            {t('hand.addLink')}
          </Button>
          {!empty && (
            <Button tone="ghost" small disabled={busy} onClick={() => setLinking(false)}>
              {t('new.cancel')}
            </Button>
          )}
        </form>
      ) : (
        <div className="work-add-row">
          <Button tone="secondary" small onClick={onPick}>
            {t('work.addFiles')}
          </Button>
          <Button tone="secondary" small onClick={() => setLinking(true)}>
            {t('work.addLink')}
          </Button>
        </div>
      )}
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

/** One piece of proof: what it is, who added it, and what Kalem saw in it (or that it is still reading it). */
function Piece({ task, e }: { task: Task; e: Evidence }) {
  const t = useT();
  const live = useApp((s) => s.live);
  const lang = useApp((s) => s.lang);
  const removeEvidence = useApp((s) => s.removeEvidence);
  const person = usePerson();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const mine = live ? e.author === live.me : true;
  const removable = mine && !task.execution.accepted && !live?.archived;
  const b = useApp.getState().backend;
  const href = e.url ?? (e.file && b ? b.fileUrl(e.file) : undefined);
  const seen = e.seen;
  const read = seen && seen !== 'reading' && !('unread' in seen) ? seen : null;
  const remove = async () => {
    setBusy(true);
    setProblem('');
    try {
      await removeEvidence(task.id, e.id);
    } catch (err) {
      setProblem(explain(err));
    }
    setBusy(false);
    setAsking(false);
  };
  return (
    <li className="piece">
      <span className="piece-icon" aria-hidden="true">
        <KindIcon e={e} />
      </span>
      <div className="piece-main">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" dir="auto">
            {e.title}
          </a>
        ) : (
          <b dir="auto">{e.title}</b>
        )}
        <span className="piece-meta">
          <small>{t('proof.by', { name: person(e.author)?.first ?? t('task.teammate'), day: formatDay(lang, e.at) })}</small>
          {seen === 'reading' ? (
            <span className="piece-reading" role="status">
              <i aria-hidden="true" /> {t('proof.readingShort')}
            </span>
          ) : read ? (
            <Badge tone={strengthOf(e) === 'strong' ? 'good' : strengthOf(e) === 'some' ? 'warn' : 'bad'}>{t(`proof.strength.${strengthOf(e)}` as Key)}</Badge>
          ) : null}
        </span>
      </div>
      {removable && (
        <button type="button" className="icon-btn piece-x" aria-label={t('proof.remove', { title: e.title })} onClick={() => setAsking(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      )}
      {read && (
        <details className="piece-seen" dir="auto">
          <summary>{read.summary}</summary>
          {read.shows.length > 0 && (
            <ul className="seen-list" data-kind="shows" aria-label={t('proof.shows')}>
              {read.shows.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          )}
          {read.missing.length > 0 && (
            <ul className="seen-list" data-kind="missing" aria-label={t('proof.missing')}>
              {read.missing.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          )}
          <small>{t(`proof.read.${read.how}` as Key)}</small>
        </details>
      )}
      {seen && seen !== 'reading' && 'unread' in seen && <p className="piece-note">{t(`proof.unread.${seen.unread}` as Key)}</p>}
      {problem && (
        <p className="piece-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      {asking && <Confirm title={t('proof.removeTitle')} body={t('proof.removeBody', { title: e.title })} yes={t('proof.removeYes')} no={t('new.cancel')} danger busy={busy} onYes={() => void remove()} onNo={() => setAsking(false)} />}
    </li>
  );
}

/** A file on its way up, in the same list as the proof it is about to be. */
function Sending({ u }: { u: Upload }) {
  const t = useT();
  const { retry, dismiss } = useUploads();
  return (
    <li className="piece" data-state={u.state}>
      <span className="piece-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" />
        </svg>
      </span>
      <div className="piece-main">
        <b dir="auto">{u.name}</b>
        <small>{u.state === 'failed' ? u.problem : u.state === 'waiting' ? t('work.queued') : u.percent >= 100 ? t('hand.saving') : t('work.sending', { n: Math.round(u.percent) })}</small>
      </div>
      {u.state === 'failed' && (
        <button type="button" className="icon-btn piece-x" aria-label={t('ui.dismiss')} onClick={() => dismiss(u.id)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      )}
      {u.state === 'failed' && u.retry && (
        <span className="piece-act">
          <Button tone="secondary" small onClick={() => retry(u.id)}>
            {t('work.retry')}
          </Button>
        </span>
      )}
      {u.state !== 'failed' && (
        <span className="piece-bar" role="progressbar" aria-valuenow={Math.round(u.percent)} aria-valuemin={0} aria-valuemax={100} aria-label={t('hand.uploading', { name: u.name })}>
          <i style={{ width: `${Math.max(3, u.percent)}%` }} data-waiting={u.state === 'waiting' || undefined} />
        </span>
      )}
    </li>
  );
}

function KindIcon({ e }: { e: Evidence }) {
  if (e.url) {
    return (
      <svg viewBox="0 0 24 24">
        <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
      </svg>
    );
  }
  if (/\.(png|jpe?g|webp|gif|heic|svg)$/i.test(e.title)) {
    return (
      <svg viewBox="0 0 24 24">
        <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
        <path d="m4 17 5-5 4 4 2.5-2.5L20 18" />
        <circle cx="15.5" cy="9" r="1.6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24">
      <path d="M14 3.5H7.5A2 2 0 0 0 5.5 5.5v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z" />
      <path d="M14 3.5V8h4.5M9 12.5h6M9 16h4" />
    </svg>
  );
}

/**
 * Kalem's check of all the proof read as one hand-in: how much of the task the pieces show between them, what they
 * cover and what none of them shows. While pieces are still being read it says how many are left; with one piece, that
 * piece's own reading is the check.
 */
function Together({ task }: { task: Task }) {
  const t = useT();
  const total = task.evidence.length;
  const reading = task.evidence.filter((e) => e.seen === 'reading').length;
  if (total === 0) return null;
  if (reading > 0) {
    return (
      <div className="together" data-state="reading" role="status">
        <p className="together-wait">
          <i aria-hidden="true" />
          {total === 1 ? t('proof.reading') : t('together.reading', { n: total - reading, total })}
        </p>
      </div>
    );
  }
  const v = task.together;
  if (total < 2 || !v) return null;
  const pct = Math.round(v.complete * 100);
  const tone = v.complete >= ASK_BELOW ? 'good' : v.complete >= 0.4 ? 'warn' : 'bad';
  return (
    <div className="together" dir="auto">
      <header className="together-head">
        <b>{t('together.title', { n: total })}</b>
        <span data-tone={tone}>{t('together.share', { n: pct })}</span>
      </header>
      <span className="together-meter" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('together.share', { n: pct })}>
        <i style={{ width: `${Math.max(2, pct)}%` }} data-tone={tone} />
      </span>
      <p>{v.summary}</p>
      {(v.covered.length > 0 || v.missing.length > 0) && (
        <div className="together-lists">
          {v.covered.length > 0 && (
            <div>
              <small>{t('together.covered')}</small>
              <ul className="seen-list" data-kind="shows">
                {v.covered.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          {v.missing.length > 0 && (
            <div>
              <small>{t('together.missing')}</small>
              <ul className="seen-list" data-kind="missing">
                {v.missing.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {v.ask && <p className="together-ask">{v.ask}</p>}
    </div>
  );
}

/** What Kalem found missing from the whole hand-in when it shows too little of the task, or nothing to ask about. */
function missingOf(task: Task): string[] {
  if (task.together) return task.together.complete < ASK_BELOW ? task.together.missing : [];
  const [only] = task.evidence;
  if (task.evidence.length !== 1 || !only.seen || only.seen === 'reading' || 'unread' in only.seen) return [];
  return strengthOf(only) === 'strong' ? [] : only.seen.missing;
}

/** Handing in: one button for the whole card. When Kalem found something missing, it asks first, naming it. */
function HandIn({ task, uploading }: { task: Task; uploading: boolean }) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const deliver = useApp((s) => s.deliver);
  const saving = useApp((s) => Boolean(s.saving[task.id]));
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const has = task.evidence.length > 0;
  const missing = missingOf(task);
  const go = async () => {
    setBusy(true);
    setProblem('');
    try {
      await deliver(task.id);
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
    setAsking(false);
  };
  return (
    <div className="work-go">
      <Button data-tour="deliver" busy={busy || saving} disabled={!has || uploading} onClick={() => (missing.length ? setAsking(true) : void go())}>
        {t('hand.go')}
      </Button>
      <p className="work-go-why" role={problem ? 'alert' : undefined} data-tone={problem ? 'bad' : undefined}>
        {problem || (uploading ? t('hand.waitUpload') : has ? t('hand.ready') : t('hand.needProof'))}
      </p>
      {asking && <Confirm title={t('hand.askTitle')} body={t('hand.askBody', { list: formatList(lang, missing.slice(0, 3)) })} yes={t('hand.askYes')} no={t('hand.askNo')} busy={busy} onYes={() => void go()} onNo={() => setAsking(false)} />}
    </div>
  );
}

/** A teammate checks handed-in work: accept it, or send it back saying what to change. */
function Check({ task }: { task: Task }) {
  const t = useT();
  const check = useApp((s) => s.check);
  const [mode, setMode] = useState<'ask' | 'back'>('ask');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'accept' | 'back'>('');
  const [problem, setProblem] = useState('');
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
    <div className="work-go">
      {mode === 'ask' ? (
        <div className="work-pair">
          <Button tone="secondary" disabled={busy !== ''} onClick={() => setMode('back')}>
            {t('check.sendBack')}
          </Button>
          <Button busy={busy === 'accept'} disabled={busy !== ''} onClick={() => void run(true)}>
            {t('check.accept')}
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
          <div className="work-pair">
            <Button tone="ghost" onClick={() => setMode('ask')} disabled={busy !== ''}>
              {t('new.cancel')}
            </Button>
            <Button type="submit" tone="danger" busy={busy === 'back'} disabled={!note.trim()}>
              {t('check.sendBackGo')}
            </Button>
          </div>
        </form>
      )}
      <p className="work-go-why" role={problem ? 'alert' : undefined} data-tone={problem ? 'bad' : undefined}>
        {problem || t('check.lead')}
      </p>
    </div>
  );
}
