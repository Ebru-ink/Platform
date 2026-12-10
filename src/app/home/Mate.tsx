import { useEffect, useState } from 'react';
import { waterInk } from '../../brand/palette.ts';
import { OVERLOAD } from '../../engine/fairguard.ts';
import { reducedMotion } from '../motion.ts';
import { Ring } from './Ring.tsx';
import { feel } from './week.ts';
import { usePerson, useT } from '../store.ts';

interface Props {
  id: string;
  ratio: number;
  /** Where the ring stands now, while another one is only tried on. */
  was: number | null;
  index: number;
  paper: string | null;
  chosen: boolean;
  onChoose: (id: string) => void;
}

/** One teammate on the dashboard: the ring, and the same thing in numbers and in words. */
export function Mate({ id, ratio, was, index, paper, chosen, onChoose }: Props) {
  const person = usePerson();
  const t = useT();
  const p = person(id)!;
  const percent = Math.round(ratio * 100);
  const changed = was !== null && Math.round(was * 100) !== percent;
  const [drawn, setDrawn] = useState(() => reducedMotion());
  useEffect(() => {
    const at = window.setTimeout(() => setDrawn(true), 260 + index * 90);
    return () => window.clearTimeout(at);
  }, [index]);

  return (
    <li className="mate" data-member={id} data-full={ratio > OVERLOAD} data-trying={changed} style={{ '--c': waterInk(p.hex) } as React.CSSProperties}>
      <button type="button" aria-pressed={chosen} aria-label={t('mate.label', { name: p.name, n: percent })} onClick={() => onChoose(id)}>
        <span className="mate-ring">
          <Ring person={p} ratio={drawn ? ratio : 0} paper={paper} />
          <i className="mate-drip" aria-hidden="true" />
        </span>
        <span className="mate-text">
          <b>{p.first}</b>
          <em>{percent}%</em>
          <small>{changed ? t('mate.was', { n: Math.round(was * 100) }) : feel(t, ratio)}</small>
        </span>
      </button>
    </li>
  );
}
