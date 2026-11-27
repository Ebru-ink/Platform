import { C, HEX, ON_WATER, rgb } from '../../brand/palette.ts';
import { inkState, type InkState } from '../../ink/Marble.ts';
import { reducedMotion } from '../../ink/quality.ts';
import { rng } from '../../ink/random.ts';
import { Stir } from '../../ink/stir.ts';
import type { InkFrame, InkScene } from '../../ink/useInk.ts';

/**
 * The bath beside the sign-in form: ebru's five inks, combed and turning slowly, stirred by the pointer. Large drops of
 * every colour, so the panel reads as "group work, in full colour" before a word is read.
 */
export class WelcomeScene implements InkScene {
  private still = reducedMotion();
  private state: InkState;
  private stir = new Stir(0.34, 0.9, 3);
  private pointer = { x: 0, y: 0, on: false };

  constructor() {
    const r = rng(27);
    const drops = Array.from({ length: 64 }, (_, i) => ({
      x: (r() - 0.5) * 3.2,
      y: (r() - 0.5) * 2.4,
      r: i < 22 ? 0.22 + r() * 0.24 : 0.06 + r() * 0.16,
      c: [C.verm, C.blue, C.saff, C.pink, C.bone, C.blue, C.verm, C.saff][i % 8],
    }));
    this.state = inkState({
      palette: [rgb(HEX.blue), ...ON_WATER.slice(1)],
      drops,
      warp: [0.35, 1.2, 0, 0],
      comb: [0.2, 0.5, 0.42, 0],
      vein: [0.014, 0.8, 2],
      grain: 0.02,
      strokeRadius: 0.32,
    });
  }

  start(el: HTMLCanvasElement) {
    const host = el.parentElement ?? el;
    const move = (event: PointerEvent) => {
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

  frame({ t, dt, w, h }: InkFrame): InkState {
    const s = this.state;
    const time = this.still ? 6 : t;
    s.warp = [0.35, 1.2, Math.sin(time * 0.08) * 0.6, Math.cos(time * 0.06) * 0.6];
    s.comb[3] = time * 0.01;
    s.vortices = [
      { x: -0.6, y: 0.4, r: 0.6, a: 1.4 + 0.5 * Math.sin(time * 0.22) },
      { x: 0.7, y: -0.5, r: 0.65, a: -1.6 - 0.5 * Math.sin(time * 0.18 + 1) },
    ];
    if (this.pointer.on) this.stir.move((this.pointer.x - 0.5) * (w / h), 0.5 - this.pointer.y);
    this.stir.step(dt);
    s.strokes = this.stir.strokes;
    return s;
  }
}
