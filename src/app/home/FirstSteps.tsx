import { useEffect, useRef } from 'react';
import { HEX } from '../../brand/palette.ts';
import type { Key } from '../../i18n/index.ts';
import { useChrome } from '../chrome.ts';
import { gsap, reducedMotion } from '../motion.ts';
import { useApp, usePeople, useT } from '../store.ts';

interface Step {
  id: string;
  color: string;
  title: Key;
  line: Key;
  act: Key;
  done: boolean;
  run: () => void;
}

/**
 * A real project with nothing on it yet. Instead of empty rings and an empty list, the dashboard says what to do first,
 * in the order that makes ebru useful soonest, and each step opens the place where it is done. A step is ticked as soon
 * as the board shows it.
 */
export function FirstSteps() {
  const t = useT();
  const { tasks, rubric, live, go, setKalem } = useApp();
  const people = usePeople();
  const chrome = useChrome();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reducedMotion()) return;
    const enter = gsap.context(() => {
      gsap.from('.fs-step', { y: 22, opacity: 0, duration: 0.8, stagger: 0.08, delay: 0.05, ease: 'expo.out', clearProps: 'transform,opacity' });
    }, root);
    return () => enter.revert();
  }, []);

  const steps: Step[] = [
    { id: 'team', color: HEX.blue, title: 'first.team', line: 'first.teamLine', act: 'first.teamAct', done: people.length > 1, run: () => chrome?.openTeam() },
    { id: 'tasks', color: HEX.verm, title: 'first.tasks', line: 'first.tasksLine', act: 'first.tasksAct', done: tasks.length > 0, run: () => go('board') },
    ...(live?.kalemOn ? [{ id: 'notes', color: HEX.saff, title: 'first.notes' as Key, line: 'first.notesLine' as Key, act: 'first.notesAct' as Key, done: tasks.length > 0, run: () => setKalem(true) }] : []),
    { id: 'rubric', color: HEX.teal, title: 'first.rubric', line: 'first.rubricLine', act: 'first.rubricAct', done: rubric.criteria.length > 0, run: () => go('rubric') },
  ];
  const left = steps.filter((s) => !s.done).length;

  return (
    <div className="home fs" ref={root}>
      <header className="hm-top">
        <div className="hm-say">
          <h2 className="room-title">{t('first.say')}</h2>
          <p>{t('first.lead', { n: left })}</p>
        </div>
      </header>
      <ol className="fs-steps">
        {steps.map((s, i) => (
          <li key={s.id} className="fs-step hm-card" data-done={s.done || undefined} style={{ '--c': s.color } as React.CSSProperties}>
            <span className="fs-drop" aria-hidden="true">
              {s.done ? <svg viewBox="0 0 20 20"><path d="M5 10.5l3.2 3.2L15 7" /></svg> : i + 1}
            </span>
            <h3>{t(s.title)}</h3>
            <p>{t(s.line)}</p>
            <div className="hm-act">
              <button type="button" className={s.done ? 'hm-no' : 'hm-yes'} onClick={s.run}>
                {s.done ? t('first.again') : t(s.act)}
              </button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
