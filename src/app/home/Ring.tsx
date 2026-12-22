import { waterInk } from '../../brand/palette.ts';
import type { Person } from '../people.ts';
import './ring.css';

// store-free props so the marketing site can reuse this component
interface Props {
  person: Person;
  // 1.0 = 100% of even share
  ratio: number;
  // marbled texture data url; falls back to solid ink until ready
  paper: string | null;
}

// svg ellipse path starting at 12 o'clock
const oval = (rx: number, ry: number) => `M64 ${80 - ry}a${rx} ${ry} 0 0 1 0 ${ry * 2}a${rx} ${ry} 0 0 1 0 ${-ry * 2}`;
const MAIN = oval(54, 70);
const RIM = oval(61.8, 77.8);
const MORE = oval(68, 84);

// portrait framed by a progress ring with overflow arc above 100%
export function Ring({ person: p, ratio, paper }: Props) {
  const id = p.id;
  const percent = Math.round(ratio * 100);
  const inked = Math.min(100, percent);
  const more = Math.max(0, percent - 100);
  const ink = waterInk(p.hex);
  return (
    <span className="ring" style={{ '--c': ink } as React.CSSProperties}>
      <svg viewBox="0 0 128 160" aria-hidden="true">
        <defs>
          <pattern id={`ring-${id}`} width="128" height="160" patternUnits="userSpaceOnUse">
            <rect width="128" height="160" fill={ink} />
            {paper && <image href={paper} width="128" height="160" preserveAspectRatio="xMidYMid slice" />}
          </pattern>
        </defs>
        <path className="ring-track" d={MAIN} />
        <path className="ring-ink" d={MAIN} pathLength={100} stroke={`url(#ring-${id})`} strokeDasharray={`${inked} 200`} data-empty={inked === 0} />
        <path className="ring-rim" d={RIM} />
        <path className="ring-more-case" d={MORE} pathLength={100} strokeDasharray={`${more} 200`} data-empty={more === 0} />
        <path className="ring-more" d={MORE} pathLength={100} strokeDasharray={`${more} 200`} data-empty={more === 0} />
      </svg>
      <img src={p.portrait} alt="" width={190} height={252} draggable={false} loading="lazy" />
    </span>
  );
}
