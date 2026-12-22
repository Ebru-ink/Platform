import { useEffect, useState } from 'react';
import { HAND_A } from '../brand/hands.ts';
import { Hand } from '../site/ui/Hand.tsx';
import { useT } from './store.ts';
import { onHand, stopTour, type HandState } from './tour.ts';

// animated pointer and caption for the guided tour
export function TourHand() {
  const t = useT();
  const [s, set] = useState<HandState>({ on: false, x: 0, y: 0, down: false, away: false, say: '' });
  useEffect(() => onHand(set), []);
  if (!s.on) return null;
  return (
    <>
      <div className="tour-hand" data-away={s.away} style={{ transform: `translate3d(${s.x}px, ${s.y}px, 0) scale(${s.down ? 0.9 : 1})` }} aria-hidden="true">
        <Hand shape={HAND_A} ink="verm" mirror length={6600} />
      </div>
      {s.say && (
        <p className="tour-say" key={s.say} role="status">
          {s.say}
          <button type="button" onClick={stopTour}>
            {t('tour.stop')}
          </button>
        </p>
      )}
    </>
  );
}
