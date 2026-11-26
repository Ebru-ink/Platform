/**
 * The guided tour: a hand does what a person would do. It uses the real interface and the real
 * state, so it is also the backup when a live demonstration has to be skipped.
 */
import { gsap, reducedMotion } from './motion.ts';
import { classify, useApp } from './store.ts';

type Step = (t: Tour) => Promise<void>;

export interface HandState {
  on: boolean;
  x: number;
  y: number;
  down: boolean;
  /** Out of the way while the interface shows a hand of its own. */
  away: boolean;
  say: string;
}

let listener: (s: HandState) => void = () => undefined;
export const onHand = (f: (s: HandState) => void) => {
  listener = f;
  return () => {
    listener = () => undefined;
  };
};

const find = (sel: string) => document.querySelector<HTMLElement>(sel);
const centre = (el: HTMLElement, fx = 0.5, fy = 0.5): [number, number] => {
  const b = el.getBoundingClientRect();
  return [b.left + b.width * fx, b.top + b.height * fy];
};

class Tour {
  alive = true;
  hand: HandState = { on: true, x: innerWidth * 0.6, y: innerHeight + 120, down: false, away: false, say: '' };
  private tween: gsap.core.Tween | null = null;

  private show() {
    listener({ ...this.hand });
  }

  wait(s: number): Promise<void> {
    return new Promise((r) => window.setTimeout(r, s * 1000));
  }

  say(text: string) {
    this.hand.say = text;
    this.show();
  }

  away(on: boolean) {
    this.hand.away = on;
    this.show();
  }

  async to(x: number, y: number, time = 0.9): Promise<void> {
    if (!this.alive) return;
    if (reducedMotion()) {
      this.hand.x = x;
      this.hand.y = y;
      this.show();
      return;
    }
    await new Promise<void>((r) => {
      this.tween = gsap.to(this.hand, { x, y, duration: time, ease: 'power2.inOut', onUpdate: () => this.show(), onComplete: () => r(), onInterrupt: () => r() });
    });
  }

  async over(sel: string, fx = 0.5, fy = 0.5, time?: number): Promise<HTMLElement | null> {
    const el = find(sel);
    if (!el || !this.alive) return null;
    el.scrollIntoView({ block: 'nearest' });
    await this.to(...centre(el, fx, fy), time);
    return el;
  }

  async press(sel: string, fx = 0.5, fy = 0.5): Promise<void> {
    const el = await this.over(sel, fx, fy);
    if (!el || !this.alive) return;
    this.hand.down = true;
    this.show();
    await this.wait(0.16);
    el.click();
    this.hand.down = false;
    this.show();
    await this.wait(0.35);
  }

  /**
   * A real drag: the board sees the same pointer events a mouse would send. It can wait over the
   * target, and bring the thing back.
   */
  async drag(sel: string, to: () => [number, number], { hold = 0, back = false } = {}): Promise<void> {
    const el = await this.over(sel, 0.2, 0.5);
    if (!el || !this.alive) return;
    const target = el.matches('button') ? el : (el.querySelector('button') ?? el);
    const send = (type: string, on: EventTarget) => on.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: this.hand.x, clientY: this.hand.y, button: 0, pointerId: 7, pointerType: 'mouse' }));
    this.hand.down = true;
    this.show();
    send('pointerdown', target);
    await this.wait(0.2);
    const carry = ([x, y]: [number, number]) =>
      new Promise<void>((r) => {
        gsap.to(this.hand, {
          x, y, duration: reducedMotion() ? 0.01 : 1.3, ease: 'power2.inOut',
          onUpdate: () => {
            this.show();
            send('pointermove', window);
          },
          onComplete: () => r(),
        });
      });
    const home: [number, number] = [this.hand.x, this.hand.y];
    await carry(to());
    if (hold) await this.wait(hold);
    if (back) await carry(home);
    send('pointerup', window);
    this.hand.down = false;
    this.show();
    await this.wait(0.7);
  }

  stop() {
    this.alive = false;
    this.tween?.kill();
    this.hand = { on: false, x: 0, y: 0, down: false, away: false, say: '' };
    this.show();
    useApp.getState().setTouring(false);
  }
}

const boxOf = (sel: string) => find(sel)!.getBoundingClientRect();

const STEPS: Step[] = [
  async (t) => {
    t.say('One ring for each person. Omar’s is more than full.');
    await t.press('.mate[data-member="omar"] button', 0.24, 0.5);
    await t.wait(2.2);
  },
  async (t) => {
    t.say('One decision. Come close, and see the week that follows.');
    const card = await t.over('[data-tour="decide"]', 0.2, 0.84);
    card?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await t.wait(2.8);
    card?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
    await t.wait(0.5);
    useApp.getState().go('board');
    await t.wait(1.4);
  },
  async (t) => {
    t.say('Work starts on paper. Pull a slip into the water.');
    await t.drag('[data-tour="slip"]', () => {
      const b = boxOf('.bath');
      return [b.left + b.width * 0.24, b.top + b.height * 0.8];
    });
    await t.wait(1.2);
  },
  async (t) => {
    t.say('A drop fills as the work grows. Try to finish one too early.');
    await t.drag('[data-tour="floater"]', () => centre(find('[data-tour="picture"]')!));
    await t.wait(1.8);
  },
  async (t) => {
    t.say('It needs proof. Open it and add some.');
    useApp.getState().openTask('ATL-36');
    await t.wait(1.1);
    await t.over('[data-tour="dropzone"]');
    for (const name of ['https://github.com/team-atlas/app/pull/52-event-tickets-ui', 'event-tickets-screens.png', 'event-tickets-test-report.html']) {
      if (!t.alive) return;
      const task = useApp.getState().tasks.find((x) => x.id === 'ATL-36')!;
      const c = classify(name, task);
      useApp.getState().addEvidence('ATL-36', { kind: c.kind, title: c.title, source: c.source, relevance: c.relevance });
      await t.wait(0.9);
    }
    await t.over('[data-tour="equation"]');
    await t.wait(1.2);
    await t.press('[data-tour="deliver"]');
    await t.wait(1.8);
  },
  async (t) => {
    t.say('Every piece stays visible. Read one.');
    useApp.getState().go('proof');
    await t.wait(1.6);
    const bars = find('[data-tour="bars"] .pf-bar');
    if (bars) {
      const b = bars.getBoundingClientRect();
      await t.to(b.left + b.width * 0.15, b.top + b.height * 0.5);
      // The loupe comes with a hand of its own.
      t.away(true);
      for (let k = 0; k <= 16 && t.alive; k += 1) {
        const x = b.left + b.width * (0.15 + k * 0.045);
        await t.to(x, b.top + b.height * 0.5, 0.14);
        bars.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: b.top + b.height * 0.5, pointerType: 'mouse' }));
      }
      bars.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
      t.away(false);
    }
    await t.wait(0.6);
  },
  async (t) => {
    t.say('The rubric, laid on the work. The dark part has no evidence yet.');
    useApp.getState().go('rubric');
    await t.wait(2.4);
    await t.press('.rb-hit:nth-of-type(4)');
    await t.wait(2);
  },
  async (t) => {
    t.say('And the week ahead. Somebody is going under.');
    useApp.getState().go('guard');
    await t.wait(3);
    await t.over('[data-tour="move"]');
    find('[data-tour="move"]')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await t.wait(1.4);
    t.say('One move. A person says yes.');
    await t.press('.gd-yes');
    await t.wait(3.4);
  },
  async (t) => {
    t.say('Or just ask. Kalem has read the whole board.');
    await t.press('.rail-eye');
    await t.wait(2);
    await t.press('.kp-asks li:last-child button');
    t.say('');
    t.away(true);
    await t.wait(6.2);
    useApp.getState().setKalem(false);
    t.away(false);
    await t.wait(0.6);
  },
  async (t) => {
    t.say('One page for one person, with the reasons on it.');
    useApp.getState().setMember('nour');
    useApp.getState().go('report');
    await t.wait(4);
  },
  async (t) => {
    t.say('');
    useApp.getState().go('home');
    await t.wait(2);
  },
];

let tour: Tour | null = null;

export async function startTour() {
  tour?.stop();
  useApp.getState().reset();
  useApp.getState().go('home');
  const t = new Tour();
  tour = t;
  useApp.getState().setTouring(true);
  await t.wait(0.8);
  for (const step of STEPS) {
    if (!t.alive) return;
    await step(t);
  }
  if (t.alive) t.stop();
}

export function stopTour() {
  tour?.stop();
  tour = null;
}
