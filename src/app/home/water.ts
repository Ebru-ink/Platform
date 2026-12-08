import { C, HEX, ON_WATER, rgb } from '../../brand/palette.ts';
import { inkState, type InkState } from '../../ink/Marble.ts';
import { reducedMotion } from '../../ink/quality.ts';
import { rng } from '../../ink/random.ts';
import { Stir } from '../../ink/stir.ts';
import type { InkFrame, InkScene } from '../../ink/useInk.ts';

/**
 * The water behind the dashboard's sentence: ebru's inks combed slowly, drawn grey and laid over the blue, as on the
 * website's sample dashboard. It turns while the person arrives or moves over it, and rests otherwise.
 */
export class WaterScene implements InkScene {
  private still = reducedMotion();
  private state: InkState;
  private stir = new Stir(0.3, 0.9, 3);
  private pointer = { x: 0, y: 0, on: false };

  constructor() {
    const r = rng(41);
    const drops = Array.from({ length: 48 }, (_, i) => ({
      x: (r() - 0.5) * 3.6,
      y: (r() - 0.5) * 1.6,
      r: i < 16 ? 0.2 + r() * 0.22 : 0.05 + r() * 0.14,
      c: [C.blue, C.bone, C.verm, C.saff, C.pink, C.blue][i % 6],
    }));
    this.state = inkState({
      palette: [rgb(HEX.blue), ...ON_WATER.slice(1)],
      drops,
      warp: [0.3, 1.1, 0, 0],
      comb: [0.24, 0.55, 0.36, 0],
      vein: [0.012, 0.8, 2],
      grain: 0.02,
      strokeRadius: 0.3,
    });
  }

  start(el: HTMLCanvasElement) {
    const host = el.parentElement ?? el;
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const box = el.getBoundingClientRect();
      this.pointer = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height, on: true };
    };
    const leave = () => {
      this.pointer.on = false;
      this.stir.leave();
    };
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', leave);
    return () => {
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', leave);
    };
  }

  /** Whether the water is being stirred right now. */
  get stirred() {
    return this.pointer.on;
  }

  frame({ t, dt, w, h }: InkFrame): InkState {
    const s = this.state;
    const time = this.still ? 8 : t;
    s.warp = [0.3, 1.1, Math.sin(time * 0.06) * 0.5, Math.cos(time * 0.05) * 0.5];
    s.comb[3] = time * 0.008;
    s.vortices = [
      { x: -0.9, y: 0.2, r: 0.7, a: 1.2 + 0.4 * Math.sin(time * 0.2) },
      { x: 0.9, y: -0.3, r: 0.6, a: -1.3 - 0.4 * Math.sin(time * 0.16 + 1) },
    ];
    if (this.pointer.on) this.stir.move((this.pointer.x - 0.5) * (w / h), 0.5 - this.pointer.y);
    this.stir.step(dt);
    s.strokes = this.stir.strokes;
    return s;
  }
}
