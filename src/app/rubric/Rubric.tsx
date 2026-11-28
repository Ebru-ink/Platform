import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { DIGITS } from '../../brand/digits.ts';
import { HEX } from '../../brand/palette.ts';
import { evidenceConfidence } from '../../engine/fairproof.ts';
import { forecast } from '../../engine/fairguard.ts';
import { checkRubric, parseRubric, SAMPLE_RUBRIC, type Criterion } from '../../engine/rubric.ts';
import type { Task } from '../../engine/types.ts';
import { useInk } from '../../ink/useInk.ts';
import { RubricScene } from '../../site/sections/rubricScene.ts';
import { plop } from '../../site/ui/sound.ts';
import { gsap, reducedMotion, rise, useGSAP } from '../motion.ts';
import { plain } from '../../i18n/index.ts';
import { Empty } from '../Empty.tsx';
import { useApp, usePerson, useT, useTeam } from '../store.ts';
import { readText, RubricFileError } from './read.ts';
import './rubric.css';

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

/** One or two of our own numerals as one outline, 1000 units tall. */
function numeral(n: number): { w: number; parts: { d: string; x: number }[] } {
  let x = 0;
  const parts = [...String(n)].map((ch) => {
    const g = DIGITS[ch];
    const part = { d: g.d, x };
    x += g.w + 60;
    return part;
  });
  return { w: x - 60, parts };
}

/** The teacher's own rubric, cut out of paper and laid on the team's ink. */
export function Rubric() {
  const { tasks, rubric, setRubric, openTask, addTask, say, backend } = useApp();
  const realProject = useApp((s) => s.live !== null);
  const [adding, setAdding] = useState(false);
  const tr = useT();
  const team = useTeam();
  const person = usePerson();
  const root = useRef<HTMLDivElement>(null);
  const windows = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  useInk(canvas, () => new RubricScene(), { scale: 0.9, margin: '0px' });
  const mask = useId();
  const [picked, setPicked] = useState(0);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [landed, setLanded] = useState(reducedMotion());
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const [size, setSize] = useState({ w: 0, h: 0 });

  const checks = useMemo(() => checkRubric(rubric.criteria, tasks), [rubric, tasks]);
  const total = rubric.criteria.reduce((s, c) => s + c.marks, 0);
  const live = rubric.criteria.filter((c) => c.live).reduce((s, c) => s + c.marks, 0);
  const found = checks.reduce((s, c) => s + c.criterion.marks * c.cover, 0);
  const current = checks[Math.min(picked, checks.length - 1)];
  const helper = useMemo(() => [...forecast(team, tasks).members].sort((a, b) => a.peak.ratio - b.peak.ratio)[0], [team, tasks]);

  useLayoutEffect(() => {
    const el = windows.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The sheet is lowered again whenever the rubric changes.
  useEffect(() => {
    setPicked(0);
    if (reducedMotion()) return;
    setLanded(false);
    const tween = gsap.fromTo('.rb-sheet', { y: -460, rotate: -5, transformOrigin: '50% 0%' }, { y: 0, rotate: 0, duration: 1.1, ease: 'bounce.out', delay: 0.15 });
    const id = window.setTimeout(() => {
      setLanded(true);
      plop(0.6, 0.6);
    }, 780);
    return () => {
      tween.kill();
      window.clearTimeout(id);
    };
  }, [rubric.name, rubric.criteria]);

  useGSAP(() => rise(root.current!.querySelector('.room-title'), 0.2), { scope: root });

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
    say(tr('rubric.found', { n: criteria.length, marks: criteria.reduce((s, c) => s + c.marks, 0) }), 'good');
  };
  const load = async (f: File) => {
    setBusy(f.name);
    setError(null);
    try {
      await take(f.name.replace(/\.[^.]+$/, ''), await readText(f));
    } catch (e) {
      setError(tr(e instanceof RubricFileError ? e.key : 'rubric.unreadable'));
    } finally {
      setBusy(null);
    }
  };
  const addFirst = async (c: Criterion) => {
    if (adding) return;
    setAdding(true);
    try {
      // A real project lets Kalem size the new task; the sample gives it the usual three points.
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

  const cw = size.w / Math.max(1, checks.length);
  const widest = Math.max(1, ...checks.map((c) => numeral(c.criterion.marks).w));
  const k = Math.min((size.h * 0.92) / 1046, (cw * 0.84) / widest);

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
      <header>
        <h2 className="room-title">{tr('rubric.title')}</h2>
        <div className="rb-load" data-tour="upload">
          <button type="button" className="rb-upload" disabled={busy !== null} aria-busy={busy !== null || undefined} onClick={() => file.current?.click()}>
            {busy ? tr('rubric.reading', { name: busy }) : tr('rubric.upload')}
          </button>
          <button type="button" className="rb-paste" onClick={() => setPasting(!pasting)}>
            {tr('rubric.paste')}
          </button>
          {/* The sample rubric belongs to the sample board; a real project has only its own. */}
          {!rubric.sample && !realProject && (
            <button type="button" className="rb-paste" onClick={() => void setRubric(SAMPLE_RUBRIC.name, SAMPLE_RUBRIC.criteria, true)}>
              {tr('rubric.backToSample')}
            </button>
          )}
          <input
            ref={file}
            type="file"
            accept=".pdf,.docx,.txt,.md,.csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              // The same file can be chosen again after a fix.
              e.target.value = '';
              if (f) void load(f);
            }}
          />
          <small>{tr('rubric.local')}</small>
        </div>
      </header>
      {error && (
        <p className="rb-error" role="alert">
          {error}
        </p>
      )}
      {pasting && (
        <form
          className="rb-pasted"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(tr('rubric.pasted'));
            void take(tr('rubric.pasted'), text).finally(() => setBusy(null));
          }}
        >
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('rubric.placeholder')} aria-label={tr('rubric.textLabel')} rows={4} dir="auto" />
          <button type="submit" disabled={!text.trim() || busy !== null} aria-busy={busy !== null || undefined}>
            {tr('rubric.read')}
          </button>
        </form>
      )}

      {rubric.criteria.length === 0 && <Empty title={tr('empty.rubricTitle')} line={tr('empty.rubricLine')} color={HEX.bone} />}
      <div className="rb-sheet" data-tour="stencil" hidden={rubric.criteria.length === 0}>
        <div className="rb-top">
          <span>
            <b dir="auto">{rubric.name}</b>
            {rubric.sample ? tr('rubric.ours') : ''}. {tr('rubric.summary', { n: rubric.criteria.length, marks: total })}
          </span>
          <span>{tr('rubric.evidence', { found: found.toFixed(1), n: total - live })}</span>
        </div>
        <div className="rb-windows" ref={windows}>
          <canvas ref={canvas} aria-hidden="true" />
          {checks.map((c, i) => (
            <i key={c.criterion.id} className="rb-water" style={{ left: cw * i - 1, width: cw + 2, height: `${landed && !c.criterion.live ? 4 + (1 - c.cover) * 92 : 101}%`, transitionDelay: landed ? `${0.1 + i * 0.08}s` : '0s' }} />
          ))}
          {size.w > 0 && (
            <svg width={size.w + 6} height={size.h + 6} viewBox={`-3 -3 ${size.w + 6} ${size.h + 6}`} aria-hidden="true">
              <defs>
                <mask id={mask} maskUnits="userSpaceOnUse" x="-6" y="-6" width={size.w + 12} height={size.h + 12}>
                  <rect x="-6" y="-6" width={size.w + 12} height={size.h + 12} fill="#fff" />
                  {checks.map((c, i) => {
                    const n = numeral(c.criterion.marks);
                    return !c.criterion.live && n.parts.map((p, j) => <path key={`${c.criterion.id}-${j}`} d={p.d} transform={`translate(${cw * i + (cw - n.w * k) / 2 + p.x * k} ${size.h / 2 - 500 * k}) scale(${k})`} fill="#000" fillRule="evenodd" />);
                  })}
                </mask>
              </defs>
              <rect x="-6" y="-6" width={size.w + 12} height={size.h + 12} fill={HEX.bone} mask={`url(#${mask})`} />
              {checks.map((c, i) => {
                const n = numeral(c.criterion.marks);
                return n.parts.map((p, j) => (
                  <path
                    key={`${c.criterion.id}-r${j}`}
                    d={p.d}
                    transform={`translate(${cw * i + (cw - n.w * k) / 2 + p.x * k} ${size.h / 2 - 500 * k}) scale(${k})`}
                    fill="none"
                    stroke={c.criterion.live ? '#8b857b' : HEX.ink}
                    strokeWidth={2 / k}
                    strokeDasharray={c.criterion.live ? `${8 / k} ${6 / k}` : undefined}
                  />
                ));
              })}
            </svg>
          )}
          {checks.map((c, i) => (
            <button key={c.criterion.id} type="button" className="rb-hit" aria-pressed={picked === i} aria-label={tr('rubric.hit', { name: c.criterion.name, n: c.criterion.marks })} style={{ left: cw * i, width: cw }} onClick={() => (setPicked(i), plop(0.35, 0.5))} />
          ))}
        </div>
        <ul className="rb-names" style={{ gridTemplateColumns: `repeat(${checks.length}, minmax(0, 1fr))` }}>
          {checks.map((c, i) => (
            <li key={c.criterion.id} data-on={picked === i}>
              <button type="button" tabIndex={-1} onClick={() => setPicked(i)}>
                {c.criterion.name}
                <small>{c.criterion.live ? tr('rubric.live') : `${Math.round(c.cover * 100)}%`}</small>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {current && (
        <div className="rb-detail" key={current.criterion.id} aria-live="polite">
          <div>
            <h3 dir="auto">{current.criterion.name}</h3>
            <p dir="auto">{current.criterion.live ? tr('rubric.liveLine') : current.criterion.asks || tr('rubric.matched')}</p>
          </div>
          <div>
            <h3>{tr('rubric.foundTitle')}</h3>
            {current.found.length ? (
              <ul>
                {current.found.slice(0, 4).map((f) => (
                  <li key={f.id}>
                    <button type="button" onClick={() => openTask(f.id)}>
                      <i data-full />
                      {f.title.replace(' — ', ', ')}
                      <span>{f.proven.toFixed(1)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>{current.criterion.live ? tr('rubric.lookNone') : tr('rubric.none')}</p>
            )}
          </div>
          <div>
            <h3>{tr('rubric.missing')}</h3>
            {current.missing.length ? (
              <ul>
                {current.missing.slice(0, 4).map((f) => (
                  <li key={f.id}>
                    <button type="button" onClick={() => openTask(f.id)}>
                      <i />
                      {f.title.replace(' — ', ', ')}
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
              <button type="button" className="rb-add" disabled={adding} aria-busy={adding || undefined} onClick={() => void addFirst(current.criterion)}>
                <i style={{ background: person(helper.member.id)?.hex }} />
                {tr('rubric.addFor', { task: firstStep(tr, current.criterion), name: helper.member.first, n: Math.round(helper.peak.ratio * 100) })}
              </button>
            ) : null}
          </div>
        </div>
      )}
      <div className="rb-drop" aria-hidden="true">
        <p>{tr('rubric.drop')}</p>
      </div>
    </div>
  );
}
