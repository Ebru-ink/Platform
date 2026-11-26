/**
 * The board can live inside a slide of the presentation. The slide starts and stops the tour, and
 * the board hands the presenter's keys back, so the remote control keeps working after a click.
 */
import { setSound } from '../site/ui/sound.ts';
import { gsap } from './motion.ts';
import { useApp, type View } from './store.ts';
import { startTour, stopTour } from './tour.ts';

export const embedded = window.parent !== window;

/** What a slide may ask for. */
export type Ask =
  | { ebru: 'run' }
  | { ebru: 'pause' }
  | { ebru: 'tour' }
  | { ebru: 'stop' }
  | { ebru: 'reset' }
  | { ebru: 'sound'; on: boolean }
  | { ebru: 'go'; view: View }
  | { ebru: 'open'; id: string | null };

const DECK_KEYS = new Set(['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End', 'f', 'F', 'h', 'H', 'g', 'G', 'n', 'N', 't', 'T', 'p', 'P', 'm', 'M', '?']);

const tell = (data: object) => window.parent.postMessage(data, location.origin);

export function connect() {
  window.addEventListener('message', (event: MessageEvent<Ask>) => {
    if (event.origin !== location.origin || !event.data?.ebru) return;
    const ask = event.data;
    const app = useApp.getState();
    if (ask.ebru === 'run') gsap.ticker.wake();
    else if (ask.ebru === 'pause') gsap.ticker.sleep();
    else if (ask.ebru === 'tour') void startTour();
    else if (ask.ebru === 'stop') stopTour();
    else if (ask.ebru === 'sound') setSound(ask.on, false);
    else if (ask.ebru === 'go') app.go(ask.view);
    else if (ask.ebru === 'open') app.openTask(ask.id);
    else if (ask.ebru === 'reset') {
      stopTour();
      app.reset();
      useApp.getState().go('home');
    }
  });

  if (!embedded) {
    if (new URLSearchParams(location.search).has('tour')) window.setTimeout(() => void startTour(), 1200);
    return;
  }

  document.documentElement.dataset.embedded = '';
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
    const { open, kalem } = useApp.getState();
    if (!DECK_KEYS.has(event.key) && !(event.key === 'Escape' && !open && !kalem)) return;
    event.preventDefault();
    tell({ ebru: 'key', key: event.key });
  });
  window.addEventListener('load', () => tell({ ebru: 'ready' }));
}
