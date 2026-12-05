import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeCriterion } from '../../engine/rubric.ts';
import { formatDay, type Key } from '../../i18n/index.ts';
import { useApp, useT } from '../../app/store.ts';
import { openAt } from '../../app/board/Board.tsx';
import { Button, Skeleton } from '../../app/ui.tsx';
import { readText, UnreadableFile } from '../../app/read.ts';
import type { LiveBoard } from '../board.ts';
import { ApiError } from '../errors.ts';
import { ASK_LIMITS, EARLIER, mergeChats, namesFromSteps, runs, splitCitations, type Attachment, type Chat, type KalemAction, type RefInfo, type Run, type Step } from '../kalem.ts';
import { board, kalem, type BatchInput, type CapturedTask } from '../services.ts';
import './kalem-live.css';

type Tab = 'ask' | 'today' | 'meeting' | 'log';

type AIState = 'checking' | 'on' | 'off' | 'unset';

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

/**
 * Kalem in a real project, docked beside the board. Every answer is a run the person watches: the steps Kalem takes
 * (what it opened, searched, checked), then the answer, each fact linked to the task, person or proof it came from,
 * then the changes it prepared, which the person confirms with one press. Conversations are separate: a new chat
 * starts fresh, and the chats list opens in the panel itself. Pages ask it questions too ("Ask Kalem"), and the answer
 * lands here.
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
  //appwrite's own refusals have words of their own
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
    [project, userId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <section className="kl-pane kl-chats" aria-busy={busy}>
      {list === null && busy && (
        <>
          <div className="progress" role="progressbar" aria-label={t('live.loading')} />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} h={58} r={12} />
          ))}
        </>
      )}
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
        <p className="kl-problem" role="alert">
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

function Ask({ project, userId, picked, onChat }: { project: string; userId: string; picked: Picked; onChat: (id: string | null, title: string) => void }) {
  const { lang } = useApp();
  const asked = useApp((s) => s.kalemAsk);
  const t = useT();
  const [chat, setChat] = useState<string | null>(null);
  const [list, setList] = useState<Run[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attached[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const stops = useRef<(() => void)[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      stops.current.forEach((s) => s());
    },
    [],
  );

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
    let gone = false;
    setProblem('');
    if (!picked.id) {
      enter(null, '');
      setList([]);
      box.current?.focus();
      return;
    }
    setLoading(true);
    runs
      .history(project, userId, picked.id)
      .then((runs) => {
        if (gone) return;
        setList(runs);
        enter(picked.id, picked.id === EARLIER ? t('kalem.earlier') : (runs[0]?.question ?? ''));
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

  const attach = (picked: File[]) => {
    const room = ASK_LIMITS.files - files.length;
    const taken = picked.slice(0, Math.max(0, room));
    if (picked.length > taken.length) setProblem(t('kalem.filesMost', { n: ASK_LIMITS.files }));
    for (const f of taken) {
      const id = ++attachSeq;
      setFiles((all) => [...all, { id, name: f.name.slice(0, ASK_LIMITS.name), text: '', reading: true, clipped: false }]);
      readText(f)
        .then((raw) => {
          const words = raw.replace(/\s+\n/g, '\n').trim();
          setFiles((all) => {
            //the files share one limit: each takes what is left of it
            const used = all.filter((x) => x.id !== id).reduce((n, x) => n + x.text.length, 0);
            const room = Math.max(0, ASK_LIMITS.text - used);
            const kept = words.slice(0, room);
            return all.map((x) => (x.id === id ? { ...x, text: kept, reading: false, clipped: kept.length < words.length, problem: kept ? undefined : t(words ? 'kalem.fileFull' : 'kalem.fileEmpty') } : x));
          });
        })
        .catch((e) => setFiles((all) => all.map((x) => (x.id === id ? { ...x, reading: false, problem: t(e instanceof UnreadableFile ? 'kalem.fileKind' : 'kalem.fileUnread') } : x))));
    }
  };

  const ready = files.filter((f) => !f.reading && !f.problem && f.text);
  const reading = files.some((f) => f.reading);

  const ask = async (question: string, fresh = false) => {
    const q = question.trim();
    if (!q || busy || reading) return;
    setBusy(true);
    setProblem('');
    const where = fresh ? null : chat;
    const sent: Attachment[] = fresh ? [] : ready.map(({ name, text }) => ({ name, text }));
    if (fresh) {
      enter(null, '');
      setList([]);
    }
    //the box empties the moment the question leaves, and gets it back if it could not be sent
    const typed = text;
    const kept = files;
    if (!fresh) {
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
          setList((all) => {
            const i = all.findIndex((r) => r.answerId === run.answerId);
            if (i < 0) return [...all, run];
            const next = [...all];
            next[i] = run;
            return next;
          });
          if (run.status !== 'working') setBusy(false);
        },
        sent,
      );
      stops.current.push(started.stop);
      if (!where) enter(started.chat, q);
    } catch (e) {
      const err = ApiError.from(e);
      setProblem(failText(t, err.code, err.message));
      if (!fresh) {
        setText((now) => now || typed);
        setFiles((now) => (now.length ? now : kept));
      }
      setBusy(false);
    }
  };

  // A page asked a question for the person: it starts its own chat, once.
  const handled = useRef(0);
  useEffect(() => {
    if (!asked || asked.at === handled.current || busy) return;
    handled.current = asked.at;
    useApp.setState({ kalemAsk: null });
    void ask(asked.text, true);
    // ask is a fresh closure each render; the question is what matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, busy]);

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
        {loading && <div className="progress" role="progressbar" aria-label={t('live.loading')} />}
        {!loading && list.length === 0 && (
          <div className="kl-empty">
            <p>{t('kalem.empty')}</p>
            <p className="kl-can">{t('kalem.canDo')}</p>
            <ul className="kl-starts">
              {(['kalem.start1', 'kalem.start2', 'kalem.start3', 'kalem.start4'] as Key[]).map((k) => (
                <li key={k}>
                  <button type="button" disabled={busy} onClick={() => void ask(t(k))}>
                    {t(k)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {list.map((run) => (
          <RunView key={run.answerId} run={run} />
        ))}
        <div ref={end} />
      </div>
      {problem && (
        <p className="kl-problem" role="alert">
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
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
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
            {long ? t('kalem.left', { n: ASK_LIMITS.question - text.length }) : t('kalem.enter')}
          </small>
          <button type="submit" className="kl-send" disabled={busy || reading || !text.trim()} aria-busy={busy || undefined} aria-label={t('kalem.send')}>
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

/** One question and its run: the steps, the answer with its sources, the changes to confirm, the proposed moves. */
function RunView({ run }: { run: Run }) {
  const t = useT();
  const working = run.status === 'working';
  const [showSteps, setShowSteps] = useState(true);
  // Once the answer is in, the steps fold away; they stay one press away.
  useEffect(() => {
    if (run.status === 'done') setShowSteps(false);
  }, [run.status]);
  const names = useMemo(() => namesFromSteps(run.steps), [run.steps]);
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
      {run.status === 'failed' && (
        <p className="kl-problem">
          {failText(t, run.error ?? 'kalem_unavailable', '')}
          {run.error === 'ai_off' && (
            <a href="#/settings" className="kl-link">
              {t('kalem.toSettings')}
            </a>
          )}
        </p>
      )}
      {run.actions.length > 0 && <Actions run={run} />}
      {run.moves.length > 0 && <Moves ids={run.moves} refs={run.refs} />}
    </article>
  );
}

/** One line that says what a prepared change will do. */
function describe(t: ReturnType<typeof useT>, lang: 'en' | 'ar', a: KalemAction): { what: string; detail: string } {
  const bits = (xs: (string | false | undefined)[]) => xs.filter(Boolean).join(' · ');
  switch (a.kind) {
    case 'create_task':
      return { what: t('action.create', { title: a.title ?? '' }), detail: bits([a.ownerName, a.due && t('action.due', { day: formatDay(lang, a.due) }), a.points ? t('task.points', { n: a.points }) : undefined]) };
    case 'edit_task':
      return {
        what: t('action.edit', { title: a.taskTitle ?? '' }),
        detail: bits([a.title && t('action.newTitle', { title: a.title }), a.ownerName && t('action.to', { name: a.ownerName }), a.due && t('action.due', { day: formatDay(lang, a.due) }), a.points ? t('task.points', { n: a.points }) : undefined, a.notes && t('action.notes')]),
      };
    case 'start_task':
      return { what: t('action.start', { title: a.taskTitle ?? '' }), detail: '' };
    case 'add_criteria':
      return { what: t('action.criteria', { n: a.criteria?.length ?? 0 }), detail: (a.criteria ?? []).map((c) => `${c.name} (${c.marks})`).join(' · ') };
    case 'record_decision':
      return { what: t('action.decision'), detail: a.text ?? '' };
  }
}

/**
 * Carries out prepared changes in one request to the board function, with the person's own rights: new tasks, edits
 * and decisions together (rubric criteria go to the rubric beside it). Answers, for each change, the task it touched.
 */
async function carryOut(actions: KalemAction[]): Promise<Record<string, string | undefined>> {
  const s = useApp.getState();
  const live = s.live!;
  const input: Omit<BatchInput, 'project'> = { create: [], edit: [], decisions: [] };
  const edits = new Map<string, NonNullable<BatchInput['edit']>[number]>();
  const criteria: KalemAction['criteria'] = [];
  for (const a of actions) {
    switch (a.kind) {
      case 'create_task':
        input.create!.push({ title: a.title ?? '', due: a.due ?? live.deadline, owners: a.owner ? [{ member: a.owner }] : [], notes: a.notes || undefined, ...(a.points ? { points: a.points, pointsBy: 'kalem' as const } : {}) });
        break;
      case 'edit_task':
      case 'start_task': {
        const e = edits.get(a.task!) ?? { task: a.task! };
        if (a.kind === 'start_task') e.status = 'doing';
        if (a.title) e.title = a.title;
        if (a.notes) e.notes = a.notes;
        if (a.due) e.due = a.due;
        if (a.owner) e.owners = [{ member: a.owner, share: 1 }];
        if (a.points) Object.assign(e, { points: a.points, pointsBy: 'kalem' as const });
        edits.set(a.task!, e);
        break;
      }
      case 'add_criteria':
        criteria.push(...(a.criteria ?? []));
        break;
      case 'record_decision':
        input.decisions!.push({ body: a.text ?? '' });
        break;
    }
  }
  input.edit = [...edits.values()];
  const writes = input.create!.length + input.edit.length + input.decisions!.length;
  const [tasks] = await Promise.all([
    writes ? (s.backend as LiveBoard).applyBatch(input) : Promise.resolve([]),
    criteria.length
      ? s.setRubric(s.rubric.criteria.length ? s.rubric.name : 'Rubric', [...s.rubric.criteria, ...criteria.map((c, i) => makeCriterion(c.name, c.marks, c.asks ?? '', s.rubric.criteria.length + i))])
      : Promise.resolve(),
  ]);
  const made = tasks.filter((x) => !edits.has(x.$id));
  const out: Record<string, string | undefined> = {};
  for (const a of actions) {
    if (a.kind === 'edit_task' || a.kind === 'start_task') out[a.id] = a.task;
    else if (a.kind === 'create_task') {
      const i = made.findIndex((x) => x.title === (a.title ?? '').trim());
      out[a.id] = i >= 0 ? made.splice(i, 1)[0].$id : undefined;
    }
  }
  return out;
}

const KIND_ICON: Record<KalemAction['kind'], string> = {
  create_task: 'M10 5v10M5 10h10',
  edit_task: 'M5 15h3l7-7-3-3-7 7v3Z',
  start_task: 'M7 5.5v9l7-4.5-7-4.5Z',
  add_criteria: 'M6 6h8M6 10h8M6 14h5',
  record_decision: 'M5 10.5 8.5 14 15 6.5',
};

/** What was answered in this browser, so a thread that draws again before the server's mark arrives never offers a change twice. */
const answered = new Map<string, 'done' | 'skipped'>();
const answeredKey = (run: Run, a: KalemAction) => `${run.answerId}:${a.id}`;

/** The changes Kalem prepared: each confirmed (or skipped) with one press, or all of them in one request. */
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
  const [problem, setProblem] = useState('');
  const [opened, setOpened] = useState<Record<string, string | undefined>>({});
  const [batching, setBatching] = useState(false);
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
    if (!list.length || working) return;
    setState((s) => ({ ...s, ...Object.fromEntries(list.map((a) => [a.id, 'busy' as const])) }));
    setBatching(list.length > 1);
    setProblem('');
    try {
      if (yes) {
        const tasks = await carryOut(list);
        setOpened((o) => ({ ...o, ...tasks }));
      }
      for (const a of list) answered.set(answeredKey(run, a), yes ? 'done' : 'skipped');
      settle(list, yes ? 'done' : 'skipped');
      void runs.mark(run.answerId, list.length === 1 ? list[0].id : list.map((a) => a.id), yes ? 'done' : 'skipped').catch(() => undefined);
    } catch (e) {
      const b = useApp.getState().backend;
      setProblem(b ? b.explain(e) : ApiError.from(e).message);
      settle(list, null);
    }
    setBatching(false);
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
          const d = describe(t, lang, a);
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
}

function Today({ project }: { project: string }) {
  const { lang } = useApp();
  const t = useT();
  const [body, setBody] = useState<BriefBody | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [problem, setProblem] = useState('');
  const make = async () => {
    setState('busy');
    try {
      const { brief } = await kalem.brief(project, lang);
      setBody(JSON.parse(brief.body) as BriefBody);
      setState('idle');
    } catch (e) {
      const err = ApiError.from(e);
      setProblem(failText(t, err.code, err.message));
      setState('failed');
    }
  };
  return (
    <section className="kl-pane">
      <p className="kl-lead">{t('kalem.briefLead')}</p>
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
        </div>
      ) : (
        <p className="kl-empty">{t('kalem.briefNone')}</p>
      )}
      {state === 'failed' && <p className="kl-problem">{problem}</p>}
      <Button busy={state === 'busy'} onClick={() => void make()}>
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
      {problem && <p className="kl-problem">{problem}</p>}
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
      {problem && <p className="kl-problem">{problem}</p>}
      <Button busy={busy} onClick={() => void draft()}>
        {log ? t('kalem.logAgain') : t('kalem.logMake')}
      </Button>
    </section>
  );
}
