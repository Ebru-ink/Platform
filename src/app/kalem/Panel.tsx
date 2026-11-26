import { useEffect, useRef, useState } from 'react';
import { MEMBER_INK } from '../../brand/palette.ts';
import { pixelRatio, reducedMotion } from '../../ink/quality.ts';
import type { Squid } from '../../kalem/Squid.ts';
import { plop } from '../../site/ui/sound.ts';
import { gsap } from '../motion.ts';
import { useApp } from '../store.ts';
import { answer, QUESTIONS, understand, type Answer } from './answers.ts';
import './panel.css';

const INKS = ['blue', 'verm', 'saff', 'pink', 'teal'];

/** Kalem reads the board and answers. While it talks, the arms of the people concerned light up. */
export function KalemPanel() {
  const { kalem, setKalem, tasks, rubric, go, setMember } = useApp();
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLElement>(null);
  const squid = useRef<Squid | null>(null);
  const talking = useRef(0);
  const about = useRef<string[]>([]);
  const [said, setSaid] = useState<Answer | null>(null);
  const [asked, setAsked] = useState('');
  const [shown, setShown] = useState(0);
  const [text, setText] = useState('');
  const open = useRef(kalem);
  open.current = kalem;

  // The squid is only fetched when the panel is first opened.
  useEffect(() => {
    if (!kalem || squid.current) return;
    let gone = false;
    import('../../kalem/Squid.ts')
      .then(({ Squid: Animal }) => {
        if (gone || !canvas.current) return;
        const s = new Animal(canvas.current, 0.68);
        s.stage(420, 340);
        s.place(170, 560);
        squid.current = s;
        s.jet(0, -1, 1);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [kalem]);

  useEffect(() => {
    let t = 0;
    const still = reducedMotion();
    const tick = (_time: number, deltaMs: number) => {
      const s = squid.current;
      if (!s?.awake || !open.current) return;
      const dt = still ? 0.016 : Math.min(0.033, deltaMs / 1000);
      t += dt;
      talking.current = Math.max(0, talking.current - dt);
      const on = talking.current > 0;
      s.tx = 226 + Math.sin(t * 0.5) * 8;
      s.ty = 196 + Math.sin(t * 0.7 + 1) * 7;
      s.voice += ((on ? 0.35 + 0.3 * Math.sin(t * 13) * Math.sin(t * 5.3) : 0) - s.voice) * (1 - Math.exp(-dt * 12));
      s.mood = on ? 'calm' : 'curious';
      s.lookX = 210;
      s.lookY = on ? 520 : 440;
      for (let k = 0; k < 5; k += 1) s.lit[k] = on && about.current.some((id) => MEMBER_INK[id] === INKS[k]) ? 1 : 0;
      s.update(dt, t);
      s.render(0, 0, 420, 340, Math.max(1, pixelRatio()));
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      squid.current?.dispose();
      squid.current = null;
    };
  }, []);

  // Words arrive one by one.
  useEffect(() => {
    if (!said) return;
    const words = said.text.split(' ').length;
    if (reducedMotion()) {
      setShown(words);
      return;
    }
    setShown(0);
    talking.current = words * 0.085 + 0.4;
    const id = window.setInterval(() => setShown((n) => (n >= words ? n : n + 1)), 85);
    return () => window.clearInterval(id);
  }, [said]);

  const ask = (id: string, label: string) => {
    const a = answer(id, tasks, rubric.criteria);
    about.current = a.about;
    setAsked(label);
    setSaid(a);
    plop(0.5, 0.5);
  };

  return (
    <aside className="kp" ref={host} data-on={kalem} data-said={said !== null} aria-hidden={!kalem} aria-label="Kalem" data-tour="kalem">
      <button type="button" className="kp-close" aria-label="Close" onClick={() => setKalem(false)}>
        ×
      </button>
      <canvas ref={canvas} style={{ width: 420, height: 340 }} aria-hidden="true" />
      <div className="kp-talk" aria-live="polite">
        {said ? (
          <>
            <p className="kp-asked">{asked}</p>
            <p className="kp-said">
              {said.text.split(' ').map((w, i) => (
                <span key={i} data-on={i < shown}>
                  {w}{' '}
                </span>
              ))}
            </p>
            {said.go && (
              <button
                type="button"
                className="kp-go"
                onClick={() => {
                  if (said.go!.member) setMember(said.go!.member);
                  go(said.go!.view);
                  setKalem(false);
                }}
              >
                {said.go.label}
              </button>
            )}
          </>
        ) : (
          <p className="kp-said">
            <span data-on>I have read the whole board. What would you like to know?</span>
          </p>
        )}
      </div>
      <ul className="kp-asks">
        {QUESTIONS.map((q) => (
          <li key={q.id}>
            <button type="button" onClick={() => ask(q.id, q.ask)}>
              {q.ask}
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          ask(understand(text), text.trim());
          setText('');
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about this team" aria-label="Ask Kalem" />
        <button type="submit" disabled={!text.trim()}>
          Ask
        </button>
      </form>
      <p className="kp-note">Answers are written from the board by rules, without a language model.</p>
    </aside>
  );
}
