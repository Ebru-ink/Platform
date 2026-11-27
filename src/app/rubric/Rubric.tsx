import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { DIGITS } from '../../brand/digits.ts';
import { HEX } from '../../brand/palette.ts';
import { forecast } from '../../engine/fairguard.ts';
import { checkRubric, parseRubric, SAMPLE_RUBRIC } from '../../engine/rubric.ts';
import { useInk } from '../../ink/useInk.ts';
import { RubricScene } from '../../site/sections/rubricScene.ts';
import { plop } from '../../site/ui/sound.ts';
import { gsap, reducedMotion, rise, useGSAP } from '../motion.ts';
import { Empty } from '../Empty.tsx';
import { useApp, usePerson, useT, useTeam } from '../store.ts';
import { readText } from './read.ts';
import './rubric.css';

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
  const { tasks, rubric, setRubric, openTask, addTask, say } = useApp();
  const realProject = useApp((s) => s.live !== null);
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

  const take = (name: string, raw: string) => {
    const criteria = parseRubric(raw);
    if (criteria.length < 2) {
      setError(`No criteria with marks were found in ${name}. Paste the rubric as lines such as “Prototype 6”.`);
      setPasting(true);
      return;
    }
    setError(null);
    setPasting(false);
    setRubric(name, criteria);
    say(`${criteria.length} criteria and ${criteria.reduce((s, c) => s + c.marks, 0)} marks found.`, 'good');
  };
  const load = async (f: File) => {
    setBusy(f.name);
    setError(null);
    try {
      take(f.name.replace(/\.[^.]+$/, ''), await readText(f));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This file could not be read.');
    } finally {
      setBusy(null);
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
        <h2 className="room-title">Done. The way they asked.</h2>
        <div className="rb-load" data-tour="upload">
          <button type="button" className="rb-upload" disabled={busy !== null} onClick={() => file.current?.click()}>
            {busy ? `Reading ${busy}` : 'Upload a rubric'}
          </button>
          <button type="button" className="rb-paste" onClick={() => setPasting(!pasting)}>
            or paste it
          </button>
          {/* The sample rubric belongs to the sample board; a real project has only its own. */}
          {!rubric.sample && !realProject && (
            <button type="button" className="rb-paste" onClick={() => setRubric(SAMPLE_RUBRIC.name, SAMPLE_RUBRIC.criteria, true)}>
              back to the sample
            </button>
          )}
          <input ref={file} type="file" accept=".pdf,.docx,.txt,.md,.csv" hidden onChange={(e) => e.target.files?.[0] && void load(e.target.files[0])} />
          <small>PDF, Word or text. It is read in this browser and never uploaded.</small>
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
            take('Pasted rubric', text);
          }}
        >
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={'Problem and user research 5\nPrototype and testing 6\nTechnical English 6'} aria-label="Rubric text" rows={4} />
          <button type="submit" disabled={!text.trim()}>
            Read it
          </button>
        </form>
      )}

      {rubric.criteria.length === 0 && <Empty title={tr('empty.rubricTitle')} line={tr('empty.rubricLine')} color={HEX.bone} />}
      <div className="rb-sheet" data-tour="stencil" hidden={rubric.criteria.length === 0}>
        <div className="rb-top">
          <span>
            <b>{rubric.name}</b>
            {rubric.sample ? ', our own midterm' : ''}. {rubric.criteria.length} criteria, {total} marks
          </span>
          <span>
            <b>{found.toFixed(1)}</b> of {total - live} checkable marks have evidence
          </span>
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
            <button key={c.criterion.id} type="button" className="rb-hit" aria-pressed={picked === i} aria-label={`${c.criterion.name}, ${c.criterion.marks} marks`} style={{ left: cw * i, width: cw }} onClick={() => (setPicked(i), plop(0.35, 0.5))} />
          ))}
        </div>
        <ul className="rb-names" style={{ gridTemplateColumns: `repeat(${checks.length}, minmax(0, 1fr))` }}>
          {checks.map((c, i) => (
            <li key={c.criterion.id} data-on={picked === i}>
              <button type="button" tabIndex={-1} onClick={() => setPicked(i)}>
                {c.criterion.name}
                <small>{c.criterion.live ? 'judged live' : `${Math.round(c.cover * 100)}%`}</small>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {current && (
        <div className="rb-detail" key={current.criterion.id} aria-live="polite">
          <div>
            <h3>{current.criterion.name}</h3>
            <p>{current.criterion.live ? 'People award these marks on the day. ebru never scores how somebody speaks.' : current.criterion.asks || 'Matched with the board by its words.'}</p>
          </div>
          <div>
            <h3>Found on the board</h3>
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
              <p>{current.criterion.live ? 'Nothing to look for.' : 'Nothing yet.'}</p>
            )}
          </div>
          <div>
            <h3>Still missing</h3>
            {current.missing.length ? (
              <ul>
                {current.missing.slice(0, 4).map((f) => (
                  <li key={f.id}>
                    <button type="button" onClick={() => openTask(f.id)}>
                      <i />
                      {f.title.replace(' — ', ', ')}
                      <em>{f.why}</em>
                    </button>
                  </li>
                ))}
              </ul>
            ) : current.criterion.live ? (
              <p>Nothing that can be checked beforehand.</p>
            ) : current.found.length ? (
              <p>Nothing. Everything related is proven.</p>
            ) : (
              <button
                type="button"
                className="rb-add"
                onClick={() => {
                  addTask(current.criterion.start, helper.member.id, 3);
                  say(`On ${helper.member.first}’s list, who has the most room.`, 'good');
                }}
              >
                <i style={{ background: person(helper.member.id)?.hex }} />
                {current.criterion.start}. {helper.member.first} has room, at {Math.round(helper.peak.ratio * 100)}% load
              </button>
            )}
          </div>
        </div>
      )}
      <div className="rb-drop" aria-hidden="true">
        <p>Let it fall.</p>
      </div>
    </div>
  );
}
