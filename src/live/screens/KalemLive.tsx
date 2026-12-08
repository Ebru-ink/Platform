import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeCriterion } from '../../engine/rubric.ts';
import { formatDay, type Key } from '../../i18n/index.ts';
import { useApp, useT } from '../../app/store.ts';
import { openAt } from '../../app/board/Board.tsx';
import { VisualList } from '../../app/kalem/Visuals.tsx';
import { Button, Progress } from '../../app/ui.tsx';
import { readText, UnreadableFile } from '../../app/read.ts';
import type { LiveBoard } from '../board.ts';
import { tables } from '../client.ts';
import { ApiError } from '../errors.ts';
import { ASK_LIMITS, EARLIER, mergeChats, namesFromSteps, runs, splitCitations, type Attachment, type Chat, type KalemAction, type RefInfo, type Run, type Step, type Visual } from '../kalem.ts';
import type { BriefRow } from '../model.ts';
import { Query } from '../records.ts';
import { board, kalem, type BatchInput, type CapturedTask } from '../services.ts';
import './kalem-live.css';

type Tab = 'ask' | 'today' | 'meeting' | 'log';

type AIState = 'checking' | 'on' | 'off' | 'unset';

const POINTS = [1, 2, 3, 5, 8, 13] as const;

//a touch screen: Enter writes a new line there, and the arrow sends
const isCoarsePointer = () => typeof window !== 'undefined' && (window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(hover: none)').matches);

function safeIdemKey(prefix: string, answerId: string, ids: string[]): string {
  const raw = `${prefix}-${answerId}-${ids.join('.')}`.replace(/[^A-Za-z0-9_.:-]/g, '_');
  if (raw.length >= 8 && raw.length <= 128) return raw;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return `${prefix}-${answerId.slice(0, 32)}-${(hash >>> 0).toString(36)}`.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 128);
}

/** Whether Kalem can answer this person at all: their own provider, or ebru's models switched on for them. */
function useAI(open: boolean): AIState {
  const [state, setState] = useState<AIState>('checking');
  useEffect(() => {
    if (!open) return;
    let gone = false;
    //kept in memory by the service, so opening the panel again costs nothing
    kalem
      .myAI()
      .then((ai) => !gone && setState(ai.own ? 'on' : !ai.ready ? 'unset' : ai.hosted ? 'on' : 'off'))
      .catch(() => {
        //an answer the app could not read: Kalem says what is wrong when the person asks
        if (!gone) setState('on');
      });
    return () => {
      gone = true;
    };
  }, [open]);
  return state;
}

/** The panel's two widths: beside the page, or wide for long answers. Kept per device. */
const WIDE_KEY = 'ebru.kalem.wide';
const DRAFT_PREFIX = 'ebru.kalem.draft:';
const ANSWERED_STORAGE = 'ebru.kalem.answered';

/**
 * Kalem in a real project, docked beside the board. Every answer is a run the person watches: the steps Kalem takes
 * (what it opened, searched, checked), then the answer, each fact linked to the task, person or proof it came from,
 * verified visuals, then the changes it prepared, which the person confirms with one press.
 */
export function KalemLive() {
  const { kalem: open, setKalem, live, kalemTab } = useApp();
  const t = useT();
  const [tab, setTab] = useState<Tab>('ask');
  const [chat, setChat] = useState<Picked>({ id: null, at: 0 });
  const [current, setCurrent] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const shown = useCallback((id: string | null, name: string) => {
    setCurrent(id);
    setTitle(name);
  }, []);
  const [listing, setListing] = useState(false);
  const [wide, setWide] = useState(() => localStorage.getItem(WIDE_KEY) === '1');
  const ai = useAI(open && Boolean(live?.kalemOn));
  useEffect(() => {
    if (kalemTab) {
      setTab(kalemTab);
      setListing(false);
      useApp.setState({ kalemTab: null });
    }
  }, [kalemTab]);
  //the page makes room for the panel at the width it has
  useEffect(() => {
    document.documentElement.toggleAttribute('data-kalem-wide', wide);
    localStorage.setItem(WIDE_KEY, wide ? '1' : '0');
  }, [wide]);
  if (!live) return null;
  const ready = live.kalemOn && ai !== 'off' && ai !== 'unset';
  const pick = (id: string | null) => {
    setChat({ id, at: Date.now() });
    setTab('ask');
    setListing(false);
  };
  const tabs: [Tab, Key][] = [
    ['ask', 'kalem.chat'],
    ['today', 'kalem.brief'],
    ['meeting', 'kalem.capture'],
    ['log', 'kalem.log'],
  ];
  return (
    <aside className="kl" data-on={open} data-wide={wide || undefined} aria-hidden={!open} aria-label={t('kalem.title')} inert={!open || undefined}>
      <header className="kl-head">
        <span className="kl-eye" aria-hidden="true">
          <i />
        </span>
        <div className="kl-name">
          <h2>{t('kalem.title')}</h2>
          {ready && (
            <small dir="auto">{listing ? t('kalem.chatsTitle') : tab === 'ask' ? title || t('kalem.newChat') : t(tabs.find(([id]) => id === tab)![1])}</small>
          )}
        </div>
        {ready && (
          <>
            <button type="button" className="icon-btn" aria-pressed={listing} aria-label={t('kalem.chatsTitle')} title={t('kalem.chatsTitle')} onClick={() => setListing(!listing)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 6.5h16M4 12h16M4 17.5h10" />
              </svg>
            </button>
            <button type="button" className="icon-btn" aria-label={t('kalem.newChatGo')} title={t('kalem.newChatGo')} onClick={() => pick(null)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </>
        )}
        <button type="button" className="icon-btn kl-widen" aria-pressed={wide} aria-label={t(wide ? 'kalem.narrow' : 'kalem.widen')} title={t(wide ? 'kalem.narrow' : 'kalem.widen')} onClick={() => setWide(!wide)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {wide ? <path d="M14 6l-6 6 6 6M20 6l-6 6 6 6" /> : <path d="M10 6l6 6-6 6M4 6l6 6-6 6" />}
          </svg>
        </button>
        <button type="button" className="icon-btn" aria-label={t('ui.close')} title={t('ui.close')} onClick={() => setKalem(false)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      {!live.kalemOn ? (
        <Off title={t('kalem.offTitle')} line={t('kalem.off')} />
      ) : !ready ? (
        <Off title={t('kalem.aiOffTitle')} line={t(ai === 'off' ? 'kalem.aiOffLine' : 'kalem.aiUnsetLine')} act={t('kalem.toSettings')} href="#/settings" />
      ) : listing ? (
        <Chats project={live.project} userId={live.userId} current={current} onPick={pick} />
      ) : (
        <>
          <nav className="kl-tabs" role="tablist" aria-label={t('kalem.title')}>
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                {t(label)}
              </button>
            ))}
          </nav>
          <div className="kl-body" hidden={tab !== 'ask'}>
            <Ask project={live.project} userId={live.userId} picked={chat} onChat={shown} />
          </div>
          {tab === 'today' && <Today project={live.project} />}
          {tab === 'meeting' && <Meeting project={live.project} />}
          {tab === 'log' && <Log project={live.project} />}
        </>
      )}
    </aside>
  );
}

/** A chat the person chose (none: a new one), and when, so choosing the same one again still opens it. */
interface Picked {
  id: string | null;
  at: number;
}

/** Kalem cannot answer here yet: why, said before anyone types, and the way to change it. */
function Off({ title, line, act, href }: { title: string; line: string; act?: string; href?: string }) {
  return (
    <div className="kl-off">
      <span className="kl-off-mark" aria-hidden="true" />
      <h3>{title}</h3>
      <p>{line}</p>
      {act && href && (
        <a className="btn btn-primary btn-s" href={href}>
          <span className="btn-label">{act}</span>
        </a>
      )}
    </div>
  );
}

function failText(t: ReturnType<typeof useT>, code: string, fallback: string) {
  const key = `kalem.fail.${code}` as Key;
  const text = t(key);
  if (text !== key) return text;
  const own = new ApiError(0, code, fallback).key;
  return own ? t(own as Key) : fallback || t('error.generic');
}

/** Any error, in the words Kalem uses. */
const failOf = (t: ReturnType<typeof useT>, e: unknown) => {
  const err = ApiError.from(e);
  return failText(t, err.code, err.message);
};

/** The person's chats in this project, newest first, a page at a time. */
function Chats({ project, userId, current, onPick }: { project: string; userId: string; current: string | null; onPick: (id: string | null) => void }) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const [list, setList] = useState<Chat[] | null>(null);
  const [next, setNext] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const load = useCallback(
    async (after?: string) => {
      setBusy(true);
      setProblem('');
      try {
        const page = await runs.chats(project, userId, after);
        setList((shown) => (after && shown ? mergeChats(shown, page.chats) : page.chats));
        setNext(page.next);
      } catch (e) {
        setProblem(failOf(t, e));
      }
      setBusy(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, userId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <section className="kl-pane kl-chats" aria-busy={busy}>
      {list === null && busy && <Progress label={t('live.loading')} />}
      {list?.length === 0 && <p className="kl-lead">{t('kalem.noChats')}</p>}
      {list && list.length > 0 && (
        <ul>
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" aria-current={c.id === current || undefined} onClick={() => onPick(c.id)}>
                <span dir="auto">{c.id === EARLIER ? t('kalem.earlier') : c.title}</span>
                <small>{formatDay(lang, c.at.slice(0, 10))}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p className="inline-note kl-problem" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      {(next || problem) && list !== null && (
        <Button tone="secondary" small busy={busy} onClick={() => void load(problem ? undefined : next)}>
          {problem ? t('work.retry') : t('kalem.moreChats')}
        </Button>
      )}
    </section>
  );
}

/** A file read for one question, or why it could not be read. */
interface Attached extends Attachment {
  id: number;
  reading: boolean;
  problem?: string;
  clipped: boolean;
}

let attachSeq = 0;

function readDraft(project: string): { text: string; files: Attached[] } {
  try {
    const raw = sessionStorage.getItem(DRAFT_PREFIX + project);
    if (!raw) return { text: '', files: [] };
    const parsed = JSON.parse(raw) as { text?: string; files?: Attachment[] };
    return {
      text: typeof parsed.text === 'string' ? parsed.text : '',
      files: Array.isArray(parsed.files)
        ? parsed.files
            .filter((f) => f && typeof f.name === 'string' && typeof f.text === 'string')
            .slice(0, ASK_LIMITS.files)
            .map((f) => ({ id: ++attachSeq, name: f.name, text: f.text, reading: false, clipped: false }))
        : [],
    };
  } catch {
    return { text: '', files: [] };
  }
}

function writeDraft(project: string, text: string, files: Attached[]) {
  try {
    const kept = files.filter((f) => !f.reading && !f.problem && f.text).map(({ name, text: words }) => ({ name, text: words }));
    if (!text && !kept.length) sessionStorage.removeItem(DRAFT_PREFIX + project);
    else sessionStorage.setItem(DRAFT_PREFIX + project, JSON.stringify({ text, files: kept }));
  } catch {
    //sessionStorage may be full or unavailable in private browsing
  }
}

function Ask({ project, userId, picked, onChat }: { project: string; userId: string; picked: Picked; onChat: (id: string | null, title: string) => void }) {
  const { lang } = useApp();
  const asked = useApp((s) => s.kalemAsk);
  const t = useT();
  const initial = useMemo(() => readDraft(project), [project]);
  const [chat, setChat] = useState<string | null>(null);
  const [list, setList] = useState<Run[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState(initial.text);
  const [files, setFiles] = useState<Attached[]>(initial.files);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [touch] = useState(isCoarsePointer);
  const sending = useRef(false);
  const generation = useRef(0);
  const stopRun = useRef<(() => void) | undefined>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      generation.current++;
      stopRun.current?.();
    },
    [],
  );

  //draft stays in sessionStorage per project so 401 or a reload never wipes unsent text or files
  useEffect(() => {
    writeDraft(project, text, files);
  }, [project, text, files]);

  const enter = useCallback(
    (id: string | null, title: string) => {
      setChat(id);
      onChat(id, title);
    },
    [onChat],
  );

  //a chat chosen in the list, or a new one
  useEffect(() => {
    if (!picked.at) return;
    generation.current++;
    stopRun.current?.();
    stopRun.current = undefined;
    sending.current = false;
    setBusy(false);
    let gone = false;
    setProblem('');
    if (!picked.id) {
      enter(null, '');
      setList([]);
      setLoading(false);
      box.current?.focus();
      return;
    }
    setLoading(true);
    setList([]);
    enter(picked.id, picked.id === EARLIER ? t('kalem.earlier') : '');
    runs
      .history(project, userId, picked.id)
      .then((history) => {
        if (gone) return;
        setList(history);
        enter(picked.id, picked.id === EARLIER ? t('kalem.earlier') : (history[0]?.question ?? ''));
      })
      .catch((e) => !gone && setProblem(failOf(t, e)))
      .finally(() => !gone && setLoading(false));
    return () => {
      gone = true;
    };
    // t changes with the language only; the chat is what matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, project, userId, enter]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [list]);

  //the box grows with what is typed, up to a third of the panel
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [text]);

  const attach = (chosen: File[]) => {
    const room = ASK_LIMITS.files - files.length;
    const taken = chosen.slice(0, Math.max(0, room));
    if (chosen.length > taken.length) setProblem(t('kalem.filesMost', { n: ASK_LIMITS.files }));
    for (const f of taken) {
      const id = ++attachSeq;
      setFiles((all) => [...all, { id, name: f.name.slice(0, ASK_LIMITS.name), text: '', reading: true, clipped: false }]);
      readText(f)
        .then((raw) => {
          const words = raw.replace(/\s+\n/g, '\n').trim();
          setFiles((all) => {
            //the files share one limit: each takes what is left of it
            const used = all.filter((x) => x.id !== id).reduce((n, x) => n + x.text.length, 0);
            const left = Math.max(0, ASK_LIMITS.text - used);
            const kept = words.slice(0, left);
            return all.map((x) => (x.id === id ? { ...x, text: kept, reading: false, clipped: kept.length < words.length, problem: kept ? undefined : t(words ? 'kalem.fileFull' : 'kalem.fileEmpty') } : x));
          });
        })
        .catch((e) => setFiles((all) => all.map((x) => (x.id === id ? { ...x, reading: false, problem: t(e instanceof UnreadableFile ? 'kalem.fileKind' : 'kalem.fileUnread') } : x))));
    }
  };

  const ready = files.filter((f) => !f.reading && !f.problem && f.text);
  const reading = files.some((f) => f.reading);

  const ask = async (question: string, options: { fresh?: boolean; keepDraft?: boolean } = {}) => {
    const q = question.trim();
    if (!q || sending.current || busy || reading || loading) return;
    sending.current = true;
    const turn = ++generation.current;
    stopRun.current?.();
    stopRun.current = undefined;
    setBusy(true);
    setProblem('');
    const fresh = Boolean(options.fresh);
    const keepDraft = fresh || Boolean(options.keepDraft);
    const where = fresh ? null : chat;
    const sent: Attachment[] = keepDraft ? [] : ready.map(({ name, text: words }) => ({ name, text: words }));
    if (fresh) {
      enter(null, '');
      setList([]);
    }
    const typed = text;
    const kept = files;
    if (!keepDraft) {
      setText('');
      setFiles([]);
    }
    try {
      const started = await runs.ask(
        project,
        q,
        lang,
        where,
        (run) => {
          if (turn !== generation.current) return;
          setList((all) => {
            const i = all.findIndex((r) => r.answerId === run.answerId);
            if (i < 0) return [...all, run];
            const next = [...all];
            next[i] = run;
            return next;
          });
          if (run.status !== 'working') {
            sending.current = false;
            setBusy(false);
          }
        },
        sent,
      );
      if (turn !== generation.current) {
        started.stop();
        return;
      }
      stopRun.current = started.stop;
      if (!where) enter(started.chat, q);
    } catch (e) {
      if (turn !== generation.current) return;
      const err = ApiError.from(e);
      setProblem(failText(t, err.code, err.message));
      if (!keepDraft) {
        setText((now) => now || typed);
        setFiles((now) => (now.length ? now : kept));
      }
      sending.current = false;
      setBusy(false);
    }
  };

  // A page asked a question for the person: it starts its own chat, once, without touching their typed draft.
  const handled = useRef(0);
  useEffect(() => {
    if (!asked || asked.at === handled.current || busy || sending.current || loading || reading) return;
    handled.current = asked.at;
    useApp.setState({ kalemAsk: null });
    void ask(asked.text, { fresh: true, keepDraft: true });
    // ask is a fresh closure each render; the question is what matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, busy, loading, reading]);

  const long = text.length > ASK_LIMITS.question * 0.85;
  return (
    <section
      className="kl-ask"
      onDragOver={(e) => [...e.dataTransfer.types].includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        attach([...e.dataTransfer.files]);
      }}
    >
      <div className="kl-thread" aria-live="polite" aria-busy={loading}>
        {loading && <Progress label={t('live.loading')} />}
        {!loading && list.length === 0 && (
          <div className="kl-empty">
            <p>{t('kalem.empty')}</p>
            <p className="kl-can">{t('kalem.canDo')}</p>
            <ul className="kl-starts">
              {(['kalem.start1', 'kalem.start2', 'kalem.start3', 'kalem.start4'] as Key[]).map((k) => (
                <li key={k}>
                  <button type="button" disabled={busy} onClick={() => void ask(t(k), { keepDraft: true })}>
                    {t(k)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!loading && list.map((run) => (
          <RunView key={run.answerId} run={run} busy={busy} onRetry={(q) => void ask(q, { keepDraft: true })} />
        ))}
        <div ref={end} />
      </div>
      {problem && (
        <p className="inline-note kl-problem" data-tone="bad" role="alert">
          {problem}
          {problem === t('kalem.fail.ai_off') && (
            <a href="#/settings" className="kl-link">
              {t('kalem.toSettings')}
            </a>
          )}
        </p>
      )}
      <form
        className="kl-form"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        {files.length > 0 && (
          <ul className="kl-files" aria-label={t('kalem.attached')}>
            {files.map((f) => (
              <li key={f.id} data-problem={f.problem ? true : undefined}>
                <span className="kl-file-name" dir="auto">
                  {f.name}
                </span>
                <small>{f.reading ? t('kalem.fileReading') : (f.problem ?? (f.clipped ? t('kalem.fileClipped') : t('kalem.fileChars', { n: f.text.length.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en') })))}</small>
                <button type="button" className="icon-btn" aria-label={t('kalem.fileRemove', { name: f.name })} onClick={() => setFiles((all) => all.filter((x) => x.id !== f.id))}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M7 7l10 10M17 7 7 17" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={box}
          value={text}
          rows={2}
          maxLength={ASK_LIMITS.question}
          dir="auto"
          placeholder={t('kalem.placeholder')}
          aria-label={t('kalem.ask')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            //never while a keyboard is still composing a word (keyCode 229 covers Safari, which ends the composition first)
            if (!touch && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault();
              void ask(text);
            }
          }}
        />
        <div className="kl-form-row">
          <button type="button" className="icon-btn" aria-label={t('kalem.attach')} title={t('kalem.attachHint', { n: ASK_LIMITS.files })} disabled={files.length >= ASK_LIMITS.files} onClick={() => picker.current?.click()}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m20 11.5-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
            </svg>
          </button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept=".pdf,.docx,.txt,.md,.csv,.tsv"
            onChange={(e) => {
              attach([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <small className="kl-count" data-long={long || undefined}>
            {long ? t('kalem.left', { n: ASK_LIMITS.question - text.length }) : t(touch ? 'kalem.enterTouch' : 'kalem.enter')}
          </small>
          <button type="submit" className="kl-send" disabled={busy || reading || loading || !text.trim()} aria-busy={busy || undefined} aria-label={t('kalem.send')}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </button>
        </div>
      </form>
      <p className="kl-note">{t('kalem.privateThread')}</p>
    </section>
  );
}

/** One question and its run: the steps, the answer with its sources, verified visuals, the changes to confirm, the proposed moves. */
function RunView({ run, busy, onRetry }: { run: Run; busy: boolean; onRetry: (question: string) => void }) {
  const t = useT();
  const working = run.status === 'working';
  const [showSteps, setShowSteps] = useState(true);
  // Once the answer is in, the steps fold away; they stay one press away.
  useEffect(() => {
    if (run.status === 'done') setShowSteps(false);
  }, [run.status]);
  const names = useMemo(() => namesFromSteps(run.steps), [run.steps]);
  const retryable = run.status === 'failed' && run.error !== 'ai_off' && run.error !== 'daily_limit' && run.error !== 'project_budget' && run.error !== 'ebru_budget';
  return (
    <article className="kl-run" data-status={run.status}>
      <div className="kl-q">
        <p dir="auto">{run.question}</p>
        {run.files.length > 0 && (
          <ul className="kl-q-files">
            {run.files.map((name, i) => (
              <li key={i} dir="auto">
                {name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="kl-work">
        {run.steps.length > 0 && !working && (
          <button type="button" className="kl-toggle" aria-expanded={showSteps} onClick={() => setShowSteps(!showSteps)}>
            {t('kalem.didSteps', { n: run.steps.filter((s) => s.tool !== 'note').length })} · {showSteps ? t('kalem.hideSteps') : t('kalem.showSteps')}
          </button>
        )}
        {(showSteps || working) && (
          <ol className="kl-steps">
            {run.steps.map((s) => (
              <StepView key={s.n} step={s} refs={run.refs} />
            ))}
            {working && run.text === '' && (
              <li className="kl-step kl-thinking" data-state="running">
                <i aria-hidden="true" />
                <span>{t('kalem.looking')}</span>
              </li>
            )}
          </ol>
        )}
      </div>
      {run.text && (
        <div className="kl-a" dir="auto">
          {run.text.split('\n').map((line, i) => (
            <p key={i} data-bullet={/^\s*[-•]\s/.test(line)}>
              {splitCitations(line.replace(/^\s*[-•]\s/, '')).map((part, j) =>
                typeof part === 'string' ? <span key={j}>{part}</span> : <Chip key={j} refName={part.ref} info={run.refs[part.ref]} fallback={names[part.ref]} />,
              )}
            </p>
          ))}
          {working && <span className="kl-caret" aria-hidden="true" />}
        </div>
      )}
      {run.visuals.length > 0 && <VisualList visuals={run.visuals} />}
      {run.status === 'failed' && (
        <div className="kl-fail-box">
          <p className="inline-note kl-problem" data-tone="bad" role="alert">
            {failText(t, run.error ?? 'kalem_unavailable', '')}
            {run.error === 'ai_off' && (
              <a href="#/settings" className="kl-link">
                {t('kalem.toSettings')}
              </a>
            )}
          </p>
          {retryable && (
            <Button small tone="secondary" disabled={busy} onClick={() => onRetry(run.question)}>
              {t('kalem.retry')}
            </Button>
          )}
        </div>
      )}
      {run.actions.length > 0 && <Actions run={run} />}
      {run.moves.length > 0 && <Moves ids={run.moves} refs={run.refs} />}
    </article>
  );
}

/** One line that says what a prepared change will do. */
function describe(t: ReturnType<typeof useT>, lang: 'en' | 'ar', a: KalemAction, points?: number): { what: string; detail: string } {
  const bits = (xs: (string | false | undefined)[]) => xs.filter(Boolean).join(' · ');
  const pts = points ?? a.points;
  switch (a.kind) {
    case 'create_task':
      return { what: t('action.create', { title: a.title ?? '' }), detail: bits([a.ownerName, a.due && t('action.due', { day: formatDay(lang, a.due) }), pts ? t('task.points', { n: pts }) : undefined]) };
    case 'edit_task':
      return {
        what: t('action.edit', { title: a.taskTitle ?? '' }),
        detail: bits([a.title && t('action.newTitle', { title: a.title }), a.ownerName && t('action.to', { name: a.ownerName }), a.due && t('action.due', { day: formatDay(lang, a.due) }), pts ? t('task.points', { n: pts }) : undefined, a.notes && t('action.notes')]),
      };
    case 'start_task':
      return { what: t('action.start', { title: a.taskTitle ?? '' }), detail: '' };
    case 'add_criteria':
      return { what: t('action.criteria', { n: a.criteria?.length ?? 0 }), detail: (a.criteria ?? []).map((c) => `${c.name} (${c.marks})`).join(' · ') };
    case 'record_decision':
      return { what: t('action.decision'), detail: a.text ?? '' };
  }
}

interface CarryOutResult {
  succeeded: KalemAction[];
  failed: KalemAction[];
  opened: Record<string, string | undefined>;
  error?: unknown;
}

/**
 * Carries out prepared changes with deterministic Idempotency-Keys, separating board writes from rubric writes so
 * partial failure never retries already-succeeded actions.
 */
async function carryOut(answerId: string, actions: KalemAction[], pointOverrides: Record<string, number>): Promise<CarryOutResult> {
  const s = useApp.getState();
  const live = s.live!;
  const boardActions = actions.filter((a) => a.kind !== 'add_criteria');
  const rubricActions = actions.filter((a) => a.kind === 'add_criteria');
  const input: Omit<BatchInput, 'project'> = { create: [], edit: [], decisions: [] };
  const edits = new Map<string, NonNullable<BatchInput['edit']>[number]>();
  const criteria: NonNullable<KalemAction['criteria']> = [];

  for (const a of boardActions) {
    const pts = pointOverrides[a.id] ?? a.points;
    switch (a.kind) {
      case 'create_task':
        input.create!.push({ title: a.title ?? '', due: a.due ?? live.deadline, owners: a.owner ? [{ member: a.owner }] : [], notes: a.notes || undefined, ...(pts ? { points: pts, pointsBy: 'kalem' as const } : {}) });
        break;
      case 'edit_task':
      case 'start_task': {
        const e = edits.get(a.task!) ?? { task: a.task! };
        if (a.kind === 'start_task') e.status = 'doing';
        if (a.title) e.title = a.title;
        if (a.notes) e.notes = a.notes;
        if (a.due) e.due = a.due;
        if (a.owner) e.owners = [{ member: a.owner, share: 1 }];
        if (pts) Object.assign(e, { points: pts, pointsBy: 'kalem' as const });
        edits.set(a.task!, e);
        break;
      }
      case 'record_decision':
        input.decisions!.push({ body: a.text ?? '' });
        break;
    }
  }
  for (const a of rubricActions) criteria.push(...(a.criteria ?? []));
  input.edit = [...edits.values()];

  const succeeded: KalemAction[] = [];
  const failed: KalemAction[] = [];
  const opened: Record<string, string | undefined> = {};
  let firstError: unknown;

  const liveBoard = s.backend as LiveBoard;
  const writes = input.create!.length + input.edit.length + input.decisions!.length;

  const [boardRes, rubricRes] = await Promise.allSettled([
    writes ? liveBoard.applyBatch(input, safeIdemKey('klb', answerId, boardActions.map((a) => a.id))) : Promise.resolve([]),
    criteria.length
      ? liveBoard.setRubric(
          s.rubric.criteria.length ? s.rubric.name : 'Rubric',
          [...s.rubric.criteria, ...criteria.map((c, i) => makeCriterion(c.name, c.marks, c.asks ?? '', s.rubric.criteria.length + i))],
          false,
          safeIdemKey('klr', answerId, rubricActions.map((a) => a.id)),
        )
      : Promise.resolve(),
  ]);

  if (boardActions.length) {
    if (boardRes.status === 'fulfilled') {
      succeeded.push(...boardActions);
      const made = boardRes.value.filter((x) => !edits.has(x.$id));
      for (const a of boardActions) {
        if (a.kind === 'edit_task' || a.kind === 'start_task') opened[a.id] = a.task;
        else if (a.kind === 'create_task') {
          const i = made.findIndex((x) => x.title === (a.title ?? '').trim());
          opened[a.id] = i >= 0 ? made.splice(i, 1)[0].$id : undefined;
        }
      }
    } else {
      failed.push(...boardActions);
      firstError ??= boardRes.reason;
    }
  }

  if (rubricActions.length) {
    if (rubricRes.status === 'fulfilled') succeeded.push(...rubricActions);
    else {
      failed.push(...rubricActions);
      firstError ??= rubricRes.reason;
    }
  }

  return { succeeded, failed, opened, error: firstError };
}

const KIND_ICON: Record<KalemAction['kind'], string> = {
  create_task: 'M10 5v10M5 10h10',
  edit_task: 'M5 15h3l7-7-3-3-7 7v3Z',
  start_task: 'M7 5.5v9l7-4.5-7-4.5Z',
  add_criteria: 'M6 6h8M6 10h8M6 14h5',
  record_decision: 'M5 10.5 8.5 14 15 6.5',
};

/** Persisted answered map so reloads before server mark settles never re-offer completed actions. */
function loadAnswered(): Map<string, 'done' | 'skipped'> {
  const map = new Map<string, 'done' | 'skipped'>();
  try {
    const raw = sessionStorage.getItem(ANSWERED_STORAGE);
    if (!raw) return map;
    for (const [k, v] of Object.entries(JSON.parse(raw) as Record<string, string>)) {
      if (v === 'done' || v === 'skipped') map.set(k, v);
    }
  } catch {
    //ignore storage errors
  }
  return map;
}

const answered = loadAnswered();
const answeredKey = (run: Run, a: KalemAction) => `${run.answerId}:${a.id}`;

function persistAnswered() {
  try {
    const entries = [...answered.entries()].slice(-200);
    sessionStorage.setItem(ANSWERED_STORAGE, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    //ignore storage errors
  }
}

/** The changes Kalem prepared: each confirmed (or skipped) with one press, with interactive point controls on tasks. */
function Actions({ run }: { run: Run }) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const [state, setState] = useState<Record<string, 'busy' | 'done' | 'skipped'>>(() => {
    const first: Record<string, 'busy' | 'done' | 'skipped'> = {};
    for (const a of run.actions) {
      const s = a.state ?? answered.get(answeredKey(run, a));
      if (s) first[a.id] = s;
    }
    return first;
  });
  const [points, setPoints] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const a of run.actions) {
      if ((a.kind === 'create_task' || a.kind === 'edit_task') && a.points) init[a.id] = a.points;
    }
    return init;
  });
  const [problem, setProblem] = useState('');
  const [opened, setOpened] = useState<Record<string, string | undefined>>({});
  const [batching, setBatching] = useState(false);
  const busyLock = useRef(false);
  const open = run.actions.filter((a) => !state[a.id]);
  const working = Object.values(state).includes('busy');

  const settle = (list: KalemAction[], to: 'done' | 'skipped' | null) =>
    setState((s) => {
      const next = { ...s };
      for (const a of list) {
        if (to) next[a.id] = to;
        else delete next[a.id];
      }
      return next;
    });

  const run_ = async (asked: KalemAction[], yes: boolean) => {
    const list = asked.filter((a) => !answered.has(answeredKey(run, a)));
    if (!list.length || working || busyLock.current) return;
    busyLock.current = true;
    setState((s) => ({ ...s, ...Object.fromEntries(list.map((a) => [a.id, 'busy' as const])) }));
    setBatching(list.length > 1);
    setProblem('');
    try {
      if (yes) {
        const res = await carryOut(run.answerId, list, points);
        if (Object.keys(res.opened).length) setOpened((o) => ({ ...o, ...res.opened }));
        if (res.succeeded.length) {
          for (const a of res.succeeded) answered.set(answeredKey(run, a), 'done');
          persistAnswered();
          settle(res.succeeded, 'done');
          await runs
            .mark(run.answerId, res.succeeded.length === 1 ? res.succeeded[0].id : res.succeeded.map((a) => a.id), 'done')
            .catch(() => undefined);
        }
        if (res.failed.length) {
          const b = useApp.getState().backend;
          setProblem(b ? b.explain(res.error) : ApiError.from(res.error).message);
          settle(res.failed, null);
        }
      } else {
        for (const a of list) answered.set(answeredKey(run, a), 'skipped');
        persistAnswered();
        settle(list, 'skipped');
        await runs.mark(run.answerId, list.length === 1 ? list[0].id : list.map((a) => a.id), 'skipped').catch(() => undefined);
      }
    } catch (e) {
      const b = useApp.getState().backend;
      setProblem(b ? b.explain(e) : ApiError.from(e).message);
      settle(list, null);
    } finally {
      busyLock.current = false;
      setBatching(false);
    }
  };

  return (
    <section className="kl-actions" aria-label={t('action.title')}>
      <header className="kl-actions-head">
        <div>
          <b>{t('action.title')}</b>
          <small>{t('action.lead')}</small>
        </div>
        {(open.length > 1 || batching) && (
          <span className="kl-actions-all">
            <Button small tone="ghost" disabled={working} onClick={() => void run_(open, false)}>
              {t('action.skipAll')}
            </Button>
            <Button small busy={batching} disabled={working && !batching} onClick={() => void run_(open, true)}>
              {t('action.all', { n: batching ? run.actions.filter((a) => state[a.id] === 'busy').length : open.length })}
            </Button>
          </span>
        )}
      </header>
      <ul>
        {run.actions.map((a) => {
          const s = state[a.id];
          const chosenPts = points[a.id] ?? a.points;
          const d = describe(t, lang, a, chosenPts);
          const canSize = !s && (a.kind === 'create_task' || (a.kind === 'edit_task' && a.points !== undefined));
          return (
            <li key={a.id} className="kl-action" data-state={s ?? 'open'}>
              <span className="kl-action-icon" data-kind={a.kind} aria-hidden="true">
                <svg viewBox="0 0 20 20">
                  <path d={KIND_ICON[a.kind]} />
                </svg>
              </span>
              <div className="kl-action-words" dir="auto">
                <b>{d.what}</b>
                {d.detail && <small>{d.detail}</small>}
                {a.why && <q>{a.why}</q>}
                {canSize && (
                  <div className="kl-pts" role="group" aria-label={t('kalem.pointsPick')}>
                    {POINTS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={chosenPts === n}
                        disabled={working}
                        onClick={() => setPoints((p) => ({ ...p, [a.id]: n }))}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="kl-action-end">
                {s === 'done' ? (
                  <span className="kl-action-done">
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <path d="M5 10.5 8.5 14 15 6.5" />
                    </svg>
                    {t('action.done')}
                    {opened[a.id] && (
                      <button type="button" className="text-btn" onClick={() => openAt(opened[a.id]!)}>
                        {t('action.open')}
                      </button>
                    )}
                  </span>
                ) : s === 'skipped' ? (
                  <em>{t('action.skipped')}</em>
                ) : (
                  <>
                    <Button small tone="ghost" disabled={working} onClick={() => void run_([a], false)}>
                      {t('action.skip')}
                    </Button>
                    <Button small tone="secondary" busy={s === 'busy' && !batching} disabled={working} onClick={() => void run_([a], true)}>
                      {t('action.do')}
                    </Button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

const TOOL_INK: Record<string, string> = {
  read_board: 'var(--bone-2)',
  find: 'var(--blue)',
  list_tasks: 'var(--blue)',
  open_task: 'var(--bone)',
  open_person: 'var(--pink)',
  open_evidence: 'var(--verm)',
  check_workload: 'var(--saff)',
  check_rubric: 'var(--teal)',
  list_decisions: 'var(--bone-2)',
  propose_move: 'var(--saff)',
  propose_action: 'var(--teal)',
};

function StepView({ step, refs }: { step: Step; refs: Record<string, RefInfo> }) {
  const t = useT();
  if (step.tool === 'note') {
    return (
      <li className="kl-step kl-note-step" data-state="done" dir="auto">
        <i aria-hidden="true" />
        <q>{step.note}</q>
      </li>
    );
  }
  const label = t(`step.${step.tool}` as Key, { q: step.query ?? '' });
  const count =
    step.count === undefined
      ? ''
      : step.tool === 'find'
        ? t('step.found', { n: step.count })
        : step.tool === 'read_board' || step.tool === 'list_tasks'
          ? t('step.tasks', { n: step.count })
          : '';
  return (
    <li className="kl-step" data-state={step.state} style={{ '--c': TOOL_INK[step.tool] ?? 'var(--bone-2)' } as React.CSSProperties}>
      <i aria-hidden="true" />
      <span>
        {label}
        {step.refs?.map((r, i) => (
          <Chip key={r} refName={r} info={refs[r]} fallback={step.names?.[i]} />
        ))}
        {count && <em>{count}</em>}
        {step.state === 'failed' && <em>{t('step.failed')}</em>}
      </span>
      {step.ms !== undefined && step.state !== 'running' && <small>{step.ms < 1000 ? `${step.ms} ms` : `${(step.ms / 1000).toFixed(1)} s`}</small>}
    </li>
  );
}

/** A source: the task, person, proof, decision or criterion a fact came from. It opens where it lives on the board. */
function Chip({ refName, info, fallback }: { refName: string; info?: RefInfo; fallback?: string }) {
  const { openTask, setMember, go } = useApp();
  const title = info?.title ?? fallback ?? refName;
  const kind = info?.kind ?? kindOf(refName);
  const openIt = () => {
    if (!info) return;
    switch (info.kind) {
      case 'task':
        openTask(info.id);
        break;
      case 'evidence':
      case 'move':
      case 'action':
        if (info.task) openTask(info.task);
        break;
      case 'person':
        setMember(info.id);
        go('report');
        break;
      case 'criterion':
        go('rubric');
        break;
      case 'decision':
        go('home');
        break;
    }
  };
  return (
    <button type="button" className="kl-chip" data-kind={kind} disabled={!info || (info.kind === 'action' && !info.task)} title={title} onClick={openIt}>
      <b>{refName.replace(/\d+$/, '')}</b>
      {title.length > 38 ? `${title.slice(0, 36)}…` : title}
    </button>
  );
}

function kindOf(ref: string): RefInfo['kind'] {
  return ({ T: 'task', P: 'person', E: 'evidence', D: 'decision', C: 'criterion', M: 'move', A: 'action' } as const)[ref[0] as 'T'] ?? 'task';
}

/** The moves Kalem proposed to the team. People decide: each is applied by the board function, or dismissed. */
function Moves({ ids, refs }: { ids: string[]; refs: Record<string, RefInfo> }) {
  const t = useT();
  const [done, setDone] = useState<Record<string, 'applied' | 'dismissed' | 'busy'>>({});
  const [problem, setProblem] = useState('');
  const moveRefs = Object.entries(refs).filter(([, r]) => r.kind === 'move');
  const act = async (id: string, apply: boolean) => {
    setDone((d) => ({ ...d, [id]: 'busy' }));
    setProblem('');
    try {
      const live = useApp.getState().backend as LiveBoard | null;
      //through the live board, so the task shows its new owner at once
      if (apply) await (live ? live.applyMove(id) : board.applyMove(id));
      else await (live ? live.dismissMove(id) : board.dismissMove(id));
      setDone((d) => ({ ...d, [id]: apply ? 'applied' : 'dismissed' }));
    } catch (e) {
      setDone((d) => {
        const next = { ...d };
        delete next[id];
        return next;
      });
      setProblem(failOf(t, e));
    }
  };
  return (
    <section className="kl-actions kl-moves" aria-label={t('kalem.proposes')}>
      <header className="kl-actions-head">
        <div>
          <b>{t('kalem.proposes')}</b>
          <small>{t('kalem.proposesLead')}</small>
        </div>
      </header>
      <ul>
        {ids.map((id) => {
          const ref = moveRefs.find(([, r]) => r.id === id);
          const state = done[id];
          return (
            <li key={id} className="kl-action" data-state={state === 'applied' ? 'done' : state === 'dismissed' ? 'skipped' : 'open'}>
              <span className="kl-action-icon" data-kind="move" aria-hidden="true">
                <svg viewBox="0 0 20 20">
                  <path d="M4 10h12M12 6l4 4-4 4" />
                </svg>
              </span>
              <div className="kl-action-words" dir="auto">
                <b>{ref ? ref[1].title : id}</b>
              </div>
              <div className="kl-action-end">
                {state === 'applied' || state === 'dismissed' ? (
                  <em>{t(state === 'applied' ? 'live.moveApplied' : 'live.moveDismissed')}</em>
                ) : (
                  <>
                    <Button small tone="ghost" disabled={state === 'busy'} onClick={() => void act(id, false)}>
                      {t('kalem.dismiss')}
                    </Button>
                    <Button small tone="secondary" busy={state === 'busy'} onClick={() => void act(id, true)}>
                      {t('kalem.apply')}
                    </Button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {problem && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

interface BriefBody {
  headline: string;
  items: { kind: string; text: string }[];
  decision: { text: string };
  visuals?: Visual[];
}

function parseBrief(row: BriefRow | undefined): BriefBody | null {
  if (!row?.body) return null;
  try {
    return JSON.parse(row.body) as BriefBody;
  } catch {
    return null;
  }
}

function pickBrief(rows: BriefRow[], lang: string): BriefRow | undefined {
  return rows.find((r) => r.language === lang) ?? rows[0];
}

function Today({ project }: { project: string }) {
  const { lang } = useApp();
  const t = useT();
  const [body, setBody] = useState<BriefBody | null>(() => {
    const live = useApp.getState().backend as LiveBoard | null;
    return parseBrief(pickBrief(live?.briefs ?? [], lang));
  });
  const [state, setState] = useState<'idle' | 'working' | 'failed'>('idle');
  const [problem, setProblem] = useState('');
  const closedRef = useRef(false);
  const timerRef = useRef(0);
  const requestingRef = useRef(false);

  const loadLatest = useCallback(async () => {
    const page = await tables.listRows<BriefRow>({
      tableId: 'briefs',
      queries: [Query.equal('project', project), Query.orderDesc('day'), Query.limit(4)],
    });
    const chosen = pickBrief(page.rows, lang);
    if (chosen) {
      (useApp.getState().backend as LiveBoard | null)?.keepBrief(chosen);
      const parsed = parseBrief(chosen);
      if (parsed && !closedRef.current) setBody(parsed);
    }
  }, [project, lang]);

  const pollStatus = useCallback(
    (startedAt: number) => {
      window.clearTimeout(timerRef.current);
      const tick = async () => {
        if (closedRef.current) return;
        if (Date.now() - startedAt > 160_000) {
          setProblem(failText(t, 'kalem_slow', ''));
          setState('failed');
          return;
        }
        try {
          const res = await kalem.briefStatus(project, lang);
          if (closedRef.current) return;
          if (res.status === 'done') {
            await loadLatest();
            if (!closedRef.current) setState('idle');
            return;
          }
          if (res.status === 'failed') {
            setProblem(failText(t, res.error || 'kalem_unavailable', ''));
            setState('failed');
            return;
          }
          if (res.status === 'idle') {
            await loadLatest();
            if (!closedRef.current) setState('idle');
            return;
          }
        } catch (e) {
          const err = ApiError.from(e);
          if (err.status === 401 || err.status === 403 || err.status === 404) {
            setProblem(failText(t, err.code, err.message));
            setState('failed');
            return;
          }
        }
        if (!closedRef.current) {
          timerRef.current = window.setTimeout(() => void tick(), document.hidden ? 6000 : 2500);
        }
      };
      timerRef.current = window.setTimeout(() => void tick(), 2000);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, lang, loadLatest],
  );

  //hydrate existing brief and resume in-progress brief after page reload
  useEffect(() => {
    closedRef.current = false;
    void loadLatest().catch(() => undefined);
    kalem
      .briefStatus(project, lang)
      .then((res) => {
        if (closedRef.current) return;
        if (res.status === 'working') {
          setState('working');
          pollStatus(Date.now());
        }
      })
      .catch(() => undefined);
    return () => {
      closedRef.current = true;
      window.clearTimeout(timerRef.current);
    };
  }, [project, lang, loadLatest, pollStatus]);

  const make = async () => {
    if (requestingRef.current || state === 'working') return;
    requestingRef.current = true;
    setProblem('');
    setState('working');
    try {
      await kalem.briefAsync(project, lang);
      if (!closedRef.current) pollStatus(Date.now());
    } catch (e) {
      const err = ApiError.from(e);
      if (!closedRef.current) {
        setProblem(failText(t, err.code, err.message));
        setState('failed');
      }
    } finally {
      requestingRef.current = false;
    }
  };

  return (
    <section className="kl-pane">
      <p className="kl-lead">{t('kalem.briefLead')}</p>
      {state === 'working' && (
        <div className="kl-writing" role="status" aria-live="polite">
          <span className="kl-writing-spin" aria-hidden="true" />
          <b>{t('kalem.briefWriting')}</b>
          <small>{t('kalem.briefWritingHint')}</small>
        </div>
      )}
      {body ? (
        <div className="kl-brief" dir="auto">
          <h3>{body.headline}</h3>
          <ul>
            {body.items.map((it, i) => (
              <li key={i} data-kind={it.kind}>
                {it.text}
              </li>
            ))}
          </ul>
          {body.decision?.text && <p className="kl-decide">{body.decision.text}</p>}
          {body.visuals && body.visuals.length > 0 && <VisualList visuals={body.visuals} />}
        </div>
      ) : (
        state !== 'working' && <p className="kl-empty">{t('kalem.briefNone')}</p>
      )}
      {state === 'failed' && <p className="inline-note kl-problem" data-tone="bad" role="alert">{problem}</p>}
      <Button busy={state === 'working'} disabled={state === 'working'} onClick={() => void make()}>
        {body ? t('kalem.briefAgain') : t('kalem.briefMake')}
      </Button>
    </section>
  );
}

function Meeting({ project }: { project: string }) {
  const { lang, say } = useApp();
  const t = useT();
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ tasks: CapturedTask[]; decisions: { body: string; quote: string }[]; questions: string[] } | null>(null);
  const [state, setState] = useState<'idle' | 'reading' | 'adding'>('idle');
  const [problem, setProblem] = useState('');
  const read = async () => {
    setState('reading');
    setProblem('');
    try {
      setFound(await kalem.capture(project, text, lang));
    } catch (e) {
      const err = ApiError.from(e);
      setProblem(failText(t, err.code, err.message));
    }
    setState('idle');
  };
  const add = async () => {
    if (!found) return;
    setState('adding');
    setProblem('');
    try {
      const fresh = found.tasks.filter((x) => !x.matches);
      const res = await board.import(
        project,
        fresh.map((x) => ({ title: x.title, owners: x.owner ? [{ member: x.owner }] : [], due: x.due ?? undefined, points: x.points ?? undefined, pointsBy: x.points ? ('kalem' as const) : undefined })),
        found.decisions.map((d) => ({ body: d.body })),
      );
      say(t('kalem.imported', { tasks: res.tasks, decisions: res.decisions }), 'good');
      setFound(null);
      setText('');
    } catch (e) {
      setProblem(failOf(t, e));
    }
    setState('idle');
  };
  const newTasks = found?.tasks.filter((x) => !x.matches) ?? [];
  return (
    <section className="kl-pane">
      <p className="kl-lead">{t('kalem.meetingLead')}</p>
      {!found ? (
        <>
          <textarea className="kl-paste" value={text} dir="auto" rows={9} maxLength={20000} placeholder={t('kalem.capturePlaceholder')} onChange={(e) => setText(e.target.value)} />
          <Button busy={state === 'reading'} disabled={text.trim().length < 10} onClick={() => void read()}>
            {t('kalem.read')}
          </Button>
        </>
      ) : (
        <div className="kl-found" dir="auto">
          {found.tasks.length + found.decisions.length === 0 && <p className="kl-empty">{t('kalem.foundNothing')}</p>}
          {found.tasks.length > 0 && (
            <ul>
              {found.tasks.map((x, i) => (
                <li key={i} data-same={Boolean(x.matches)}>
                  <b>{x.title}</b> · {x.ownerName ?? t('kalem.nobody')}
                  {x.due && <> · {x.due}</>}
                  {x.matches && <em> · {t('kalem.same')}</em>}
                  <q>{x.quote}</q>
                </li>
              ))}
            </ul>
          )}
          {found.decisions.length > 0 && (
            <>
              <h4>{t('kalem.decisions')}</h4>
              <ul>
                {found.decisions.map((d, i) => (
                  <li key={i}>
                    {d.body}
                    <q>{d.quote}</q>
                  </li>
                ))}
              </ul>
            </>
          )}
          {found.questions.length > 0 && (
            <>
              <h4>{t('kalem.questions')}</h4>
              <ul>
                {found.questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </>
          )}
          <div className="kl-found-act">
            <Button tone="ghost" onClick={() => setFound(null)} disabled={state === 'adding'}>
              {t('new.cancel')}
            </Button>
            {newTasks.length + found.decisions.length > 0 && (
              <Button busy={state === 'adding'} onClick={() => void add()}>
                {t('kalem.import', { n: newTasks.length + found.decisions.length })}
              </Button>
            )}
          </div>
        </div>
      )}
      {problem && <p className="inline-note kl-problem" data-tone="bad" role="alert">{problem}</p>}
    </section>
  );
}

function Log({ project }: { project: string }) {
  const { lang } = useApp();
  const t = useT();
  const [log, setLog] = useState<Awaited<ReturnType<typeof kalem.log>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const draft = async () => {
    setBusy(true);
    setProblem('');
    setCopied(false);
    try {
      setLog(await kalem.log(project, lang));
    } catch (e) {
      const err = ApiError.from(e);
      setProblem(failText(t, err.code, err.message));
    }
    setBusy(false);
  };
  const plain = log ? log.people.map((p) => `${p.first}: ${p.summary}\n${p.items.map((i) => `- ${i.title}: ${i.what}`).join('\n')}`).join('\n\n') + `\n\n${log.note}` : '';
  return (
    <section className="kl-pane">
      <p className="kl-lead">{t('kalem.logLead')}</p>
      {log && (
        <div className="kl-log" dir="auto">
          {log.visuals && log.visuals.length > 0 && <VisualList visuals={log.visuals} />}
          {log.people.map((p) => (
            <div key={p.member}>
              <h4>{p.first}</h4>
              <p>{p.summary}</p>
              <ul>
                {p.items.map((i) => (
                  <li key={i.task}>
                    <b>{i.title}</b>: {i.what}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="kl-note">{log.note}</p>
          <Button
            tone="secondary"
            small
            onClick={() => {
              void navigator.clipboard.writeText(plain).then(() => setCopied(true));
            }}
          >
            {copied ? t('kalem.copied') : t('kalem.copy')}
          </Button>
        </div>
      )}
      {problem && <p className="inline-note kl-problem" data-tone="bad" role="alert">{problem}</p>}
      <Button busy={busy} onClick={() => void draft()}>
        {log ? t('kalem.logAgain') : t('kalem.logMake')}
      </Button>
    </section>
  );
}
