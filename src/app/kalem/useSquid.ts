import { useEffect, useRef, type RefObject } from 'react';
import { pixelRatio, reducedMotion } from '../../ink/quality.ts';
import type { Squid } from '../../kalem/Squid.ts';
import { gsap } from '../motion.ts';
import type { Person } from '../people.ts';

const INKS = ['blue', 'verm', 'saff', 'pink', 'teal'];

/**
 * Kalem in his window: fetched the first time the panel opens, drifting, talking while `talking` counts down, and
 * lighting the arms of the inks of the people an answer is about.
 */
export function useSquid(canvas: RefObject<HTMLCanvasElement | null>, open: boolean, people: Person[]) {
  const squid = useRef<Squid | null>(null);
  const talking = useRef(0);
  const about = useRef<string[]>([]);
  const isOpen = useRef(open);
  isOpen.current = open;
  const crowd = useRef(people);
  crowd.current = people;

  useEffect(() => {
    if (!open || squid.current) return;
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
  }, [open, canvas]);

  useEffect(() => {
    let t = 0;
    const still = reducedMotion();
    const tick = (_time: number, deltaMs: number) => {
      const s = squid.current;
      if (!s?.awake || !isOpen.current) return;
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
      const inks = new Set(about.current.map((id) => crowd.current.find((p) => p.id === id)?.ink));
      for (let k = 0; k < 5; k += 1) s.lit[k] = on && inks.has(INKS[k] as Person['ink']) ? 1 : 0;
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

  /** Kalem talks for a while, lighting the arms of these people. */
  const speak = (seconds: number, who: string[]) => {
    about.current = who;
    talking.current = seconds;
  };
  return speak;
}
