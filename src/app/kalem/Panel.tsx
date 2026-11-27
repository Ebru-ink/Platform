import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from '../../ink/quality.ts';
import { plop } from '../../site/ui/sound.ts';
import { useApp, usePeople, useTeam } from '../store.ts';
import { answer, QUESTIONS, understand, type Answer } from './answers.ts';
import { useSquid } from './useSquid.ts';
import './panel.css';


/** Kalem reads the board and answers. While it talks, the arms of the people concerned light up. */
export function KalemPanel() {
  const { kalem, setKalem, tasks, rubric, go, setMember } = useApp();
  const team = useTeam();
  const people = usePeople();
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLElement>(null);
  const speak = useSquid(canvas, kalem, people);
  const [said, setSaid] = useState<Answer | null>(null);
  const [asked, setAsked] = useState('');
  const [shown, setShown] = useState(0);
  const [text, setText] = useState('');

  // Words arrive one by one.
  useEffect(() => {
    if (!said) return;
    const words = said.text.split(' ').length;
    if (reducedMotion()) {
      setShown(words);
      return;
    }
    setShown(0);
    speak(words * 0.085 + 0.4, said.about);
    const id = window.setInterval(() => setShown((n) => (n >= words ? n : n + 1)), 85);
    return () => window.clearInterval(id);
  }, [said]);

  const ask = (id: string, label: string) => {
    const a = answer(id, team, people, tasks, rubric.criteria);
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
