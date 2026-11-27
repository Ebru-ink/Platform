import { useEffect, useMemo, useRef, useState } from 'react';
import type { Key } from '../../i18n/index.ts';
import { useApp, useT } from '../../app/store.ts';
import { ApiError } from '../errors.ts';
import { namesFromSteps, runs, splitCitations, type RefInfo, type Run, type Step } from '../kalem.ts';
import { board, kalem, type CapturedTask } from '../services.ts';
import './kalem-live.css';

type Tab = 'ask' | 'today' | 'meeting' | 'log';

/**
 * Kalem in a real project. Every answer is a run the person watches: the steps Kalem takes (what it opened, searched,
 * checked), then the answer, each fact linked to the task, person or proof it came from, then the changes it proposes.
 */
export function KalemLive() {
  const { kalem: open, setKalem, live } = useApp();
  const t = useT();
  const [tab, setTab] = useState<Tab>('ask');
  if (!live) return null;
  const tabs: [Tab, Key][] = [
    ['ask', 'kalem.chat'],
    ['today', 'kalem.brief'],
    ['meeting', 'kalem.capture'],
    ['log', 'kalem.log'],
  ];
  return (
    <aside className="kl" data-on={open} aria-hidden={!open} aria-label={t('kalem.title')}>
      <header className="kl-head">
        <span className="kl-eye" aria-hidden="true">
          <i />
        </span>
        <h2>{t('kalem.title')}</h2>
        <button type="button" className="kl-close" aria-label="Close" onClick={() => setKalem(false)}>
          ×
        </button>
      </header>
      {!live.kalemOn ? (
        <p className="kl-off">{t('kalem.off')}</p>
      ) : (
        <>
          <nav className="kl-tabs" role="tablist">
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                {t(label)}
              </button>
            ))}
          </nav>
          {tab === 'ask' && <Ask project={live.project} userId={live.userId} />}
          {tab === 'today' && <Today project={live.project} />}
          {tab === 'meeting' && <Meeting project={live.project} />}
          {tab === 'log' && <Log project={live.project} />}
        </>
      )}
    </aside>
  );
}

function Ask({ project, userId }: { project: string; userId: string }) {
  const { lang } = useApp();
  const t = useT();
  const [list, setList] = useState<Run[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const stops = useRef<(() => void)[]>([]);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let gone = false;
    runs
      .history(project, userId)
      .then((h) => !gone && setList(h))
      .catch(() => undefined);
    return () => {
      gone = true;
      stops.current.forEach((s) => s());
    };
  }, [project, userId]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [list]);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setProblem('');
    setText('');
    try {
      const stop = await runs.ask(project, q, lang, (run) => {
        setList((all) => {
          const i = all.findIndex((r) => r.answerId === run.answerId);
          if (i < 0) return [...all, run];
          const next = [...all];
          next[i] = run;
          return next;
        });
        if (run.status !== 'working') setBusy(false);
      });
      stops.current.push(stop);
    } catch (e) {
      const err = ApiError.from(e);
      setProblem(failText(t, err.code, err.message));
      setText(q);
      setBusy(false);
    }
  };

  return (
    <section className="kl-ask">
      <div className="kl-thread" aria-live="polite">
        {list.length === 0 && <p className="kl-empty">{t('kalem.empty')}</p>}
        {list.map((run) => (
          <RunView key={run.answerId} run={run} />
        ))}
        <div ref={end} />
      </div>
      {list.length === 0 && (
        <ul className="kl-starts">
          {(['kalem.start1', 'kalem.start2', 'kalem.start3', 'kalem.start4'] as Key[]).map((k) => (
            <li key={k}>
              <button type="button" disabled={busy} onClick={() => void ask(t(k))}>
                {t(k)}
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
      <form
        className="kl-form"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <textarea
          value={text}
          rows={2}
          maxLength={1000}
          dir="auto"
          placeholder={t('kalem.placeholder')}
          aria-label={t('kalem.ask')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void ask(text);
            }
          }}
        />
        <button type="submit" disabled={busy || !text.trim()} aria-busy={busy}>
          {busy ? <span className="kl-spin" aria-hidden="true" /> : t('kalem.send')}
        </button>
      </form>
      <p className="kl-note">
        {t('kalem.privateThread')} {t('kalem.decide')}
      </p>
    </section>
  );
}

function failText(t: ReturnType<typeof useT>, code: string, fallback: string) {
  const key = `kalem.fail.${code}` as Key;
  const text = t(key);
  return text === key ? fallback || t('error.generic') : text;
}

/** One question and its run: the steps, the answer with its sources, and the proposed changes. */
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
      <p className="kl-q" dir="auto">
        {run.question}
      </p>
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
              <li className="kl-step" data-state="running">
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
      {run.status === 'failed' && <p className="kl-problem">{failText(t, run.error ?? 'kalem_unavailable', '')}</p>}
      {run.moves.length > 0 && <Moves ids={run.moves} refs={run.refs} />}
    </article>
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
  const { openTask, setMember, go, setKalem } = useApp();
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
        if (info.task) openTask(info.task);
        break;
      case 'person':
        setMember(info.id);
        go('report');
        setKalem(false);
        break;
      case 'criterion':
        go('rubric');
        setKalem(false);
        break;
      case 'decision':
        go('board');
        break;
    }
  };
  return (
    <button type="button" className="kl-chip" data-kind={kind} disabled={!info} title={title} onClick={openIt}>
      <b>{refName.replace(/\d+$/, '')}</b>
      {title.length > 38 ? `${title.slice(0, 36)}…` : title}
    </button>
  );
}

function kindOf(ref: string): RefInfo['kind'] {
  return ({ T: 'task', P: 'person', E: 'evidence', D: 'decision', C: 'criterion', M: 'move' } as const)[ref[0] as 'T'] ?? 'task';
}

/** The changes Kalem proposed in an answer. People decide: each is applied by the board function, or dismissed. */
function Moves({ ids, refs }: { ids: string[]; refs: Record<string, RefInfo> }) {
  const t = useT();
  const { say } = useApp();
  const [done, setDone] = useState<Record<string, 'applied' | 'dismissed' | 'busy'>>({});
  const moveRefs = Object.entries(refs).filter(([, r]) => r.kind === 'move');
  const act = async (id: string, apply: boolean) => {
    setDone((d) => ({ ...d, [id]: 'busy' }));
    try {
      if (apply) await board.applyMove(id);
      else await board.dismissMove(id);
      setDone((d) => ({ ...d, [id]: apply ? 'applied' : 'dismissed' }));
      say(t(apply ? 'live.moveApplied' : 'live.moveDismissed'), apply ? 'good' : 'plain');
    } catch (e) {
      setDone((d) => {
        const next = { ...d };
        delete next[id];
        return next;
      });
      say(ApiError.from(e).message, 'warn');
    }
  };
  return (
    <div className="kl-moves">
      <p>{t('kalem.proposes')}</p>
      {ids.map((id) => {
        const ref = moveRefs.find(([, r]) => r.id === id);
        const state = done[id];
        return (
          <div key={id} className="kl-move" data-state={state ?? 'open'}>
            <span>{ref ? ref[1].title : id}</span>
            {state === 'applied' || state === 'dismissed' ? (
              <em>{t(state === 'applied' ? 'live.moveApplied' : 'live.moveDismissed')}</em>
            ) : (
              <span className="kl-move-act">
                <button type="button" disabled={state === 'busy'} onClick={() => void act(id, true)}>
                  {t('kalem.apply')}
                </button>
                <button type="button" disabled={state === 'busy'} onClick={() => void act(id, false)}>
                  {t('kalem.dismiss')}
                </button>
              </span>
            )}
          </div>
        );
      })}
    </div>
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
      <button type="button" className="kl-primary" disabled={state === 'busy'} aria-busy={state === 'busy'} onClick={() => void make()}>
        {state === 'busy' ? <span className="kl-spin" aria-hidden="true" /> : t('kalem.briefMake')}
      </button>
    </section>
  );
}

function Meeting({ project }: { project: string }) {
  const { lang, say } = useApp();
  const t = useT();
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ tasks: CapturedTask[]; decisions: { body: string; quote: string }[]; questions: string[] } | null>(null);
  const [state, setState] = useState<'idle' | 'busy'>('idle');
  const [problem, setProblem] = useState('');
  const read = async () => {
    setState('busy');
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
    setState('busy');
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
      setProblem(ApiError.from(e).message);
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
          <button type="button" className="kl-primary" disabled={state === 'busy' || text.trim().length < 10} aria-busy={state === 'busy'} onClick={() => void read()}>
            {state === 'busy' ? <span className="kl-spin" aria-hidden="true" /> : t('kalem.read')}
          </button>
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
          {newTasks.length + found.decisions.length > 0 && (
            <button type="button" className="kl-primary" disabled={state === 'busy'} onClick={() => void add()}>
              {t('kalem.import', { n: newTasks.length + found.decisions.length })}
            </button>
          )}
          <button type="button" className="kl-quiet" onClick={() => setFound(null)}>
            {t('new.cancel')}
          </button>
        </div>
      )}
      {problem && <p className="kl-problem">{problem}</p>}
    </section>
  );
}

function Log({ project }: { project: string }) {
  const { lang, say } = useApp();
  const t = useT();
  const [log, setLog] = useState<Awaited<ReturnType<typeof kalem.log>> | null>(null);
  const [busy, setBusy] = useState(false);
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
          <button
            type="button"
            className="kl-quiet"
            onClick={() => {
              void navigator.clipboard.writeText(plain).then(() => say(t('kalem.copied'), 'good'));
            }}
          >
            {t('kalem.copy')}
          </button>
        </div>
      )}
      {problem && <p className="kl-problem">{problem}</p>}
      <button type="button" className="kl-primary" disabled={busy} aria-busy={busy} onClick={() => void draft()}>
        {busy ? <span className="kl-spin" aria-hidden="true" /> : t('kalem.logMake')}
      </button>
    </section>
  );
}
