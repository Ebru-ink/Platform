import { C, MEMBER_INK, mix, ON_WATER, rgb } from '../../brand/palette.ts';
import { Cinema, topShot, type Ball, type Wave } from '../../cinema/Cinema.ts';
import { settle, type Disc } from '../../cinema/settle.ts';
import { proveTask } from '../../engine/fairproof.ts';
import type { Task } from '../../engine/types.ts';
import { inkState, type InkState } from '../../ink/Marble.ts';
import { clamp, easeOut, lerp, smooth, span } from '../../ink/random.ts';
import { pixelRatio, reducedMotion, reportFrame } from '../../ink/quality.ts';

const inkOf = (id: string | undefined) => (id ? C[MEMBER_INK[id]] : C.bone);
const DARK = rgb('#1b1b24');

/** A task that floats: position in stage heights, origin in the middle of the canvas. */
export interface Float {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hx: number;
  hy: number;
  r: number;
  grown: number;
  held: boolean;
  task: Task;
}

interface Flight {
  id: string;
  from: [number, number];
  to: [number, number];
  at: number;
  time: number;
  ink: number;
  high: number;
  land: () => void;
}

export interface Layout {
  width: number;
  height: number;
  /** Centre and radius of the finished picture, in pixels. */
  picture: { x: number; y: number; r: number };
  /** The part of the water where tasks float, in pixels. */
  tray: { left: number; top: number; right: number; bottom: number };
}

/**
 * The bath behind the board. On the left every task in progress floats as a drop that fills up from
 * its middle; on the right all proven work makes one picture, each piece as large as what it proved.
 */
export class Water {
  readonly floats: Float[] = [];
  layout: Layout = { width: 1, height: 1, picture: { x: 0, y: 0, r: 100 }, tray: { left: 0, top: 0, right: 1, bottom: 1 } };
  focus: string | null = null;
  private cinema: Cinema;
  private state: InkState = inkState({ palette: [...ON_WATER], water: 1, vein: [0.02, 1, 2.2], grain: 0.02, pool: 0.06 });
  private t = 0;
  private proven: { id: string; ink: number; area: number; shown: number }[] = [];
  private flights: Flight[] = [];
  private pulses: { x: number; y: number; at: number; power: number }[] = [];
  private dim = [0, 0, 0, 0, 0, 0, 0, 0];
  private bloom = 0;
  private still = reducedMotion();
  private first = true;

  constructor(canvas: HTMLCanvasElement) {
    this.cinema = new Cinema(canvas);
  }

  toUnits(px: number, py: number): [number, number] {
    const { width, height } = this.layout;
    return [(px - width / 2) / height, (height / 2 - py) / height];
  }

  toPixels(x: number, y: number): [number, number] {
    const { width, height } = this.layout;
    return [width / 2 + x * height, height / 2 - y * height];
  }

  /** Follow the board: what floats, and what has become part of the picture. */
  sync(tasks: Task[]) {
    const open = tasks.filter((t) => t.status === 'doing' || t.status === 'review');
    for (let i = this.floats.length - 1; i >= 0; i -= 1) if (!open.some((t) => t.id === this.floats[i].id)) this.floats.splice(i, 1);
    open.forEach((task) => {
      const known = this.floats.find((f) => f.id === task.id);
      if (known) known.task = task;
      else this.floats.push({ id: task.id, x: 0, y: 0, vx: 0, vy: 0, hx: 0, hy: 0, r: 0.1, grown: this.first ? 0.6 : 0, held: false, task });
    });
    this.arrange();
    const done = tasks.filter((t) => t.status === 'done').map((t) => ({ t, p: proveTask(t) })).filter((x) => x.p.verified > 0);
    for (let i = this.proven.length - 1; i >= 0; i -= 1) if (!done.some((d) => d.t.id === this.proven[i].id)) this.proven.splice(i, 1);
    done.forEach(({ t, p }) => {
      const known = this.proven.find((x) => x.id === t.id);
      if (known) {
        known.area = p.verified;
        known.ink = inkOf(t.assignees[0]?.member);
      } else this.proven.push({ id: t.id, ink: inkOf(t.assignees[0]?.member), area: p.verified, shown: this.first ? 1 : 0 });
    });
    this.first = false;
  }

  /** Homes for the floating tasks: a loose grid, sooner deadlines first. */
  arrange() {
    const { tray, height } = this.layout;
    const list = [...this.floats].sort((a, b) => a.task.due.localeCompare(b.task.due));
    const w = tray.right - tray.left;
    const h = tray.bottom - tray.top;
    if (w < 40 || h < 40 || list.length === 0) return;
    const cols = Math.max(1, Math.min(list.length, Math.round(Math.sqrt((list.length * w) / h) + 0.15)));
    const rows = Math.ceil(list.length / cols);
    const cell = Math.min(w / cols, h / rows);
    list.forEach((f, i) => {
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, list.length - row * cols);
      const px = tray.left + (w / inRow) * ((i % cols) + 0.5) + (row % 2 ? w * 0.03 : -w * 0.02);
      const py = tray.top + (h / rows) * (row + 0.42);
      [f.hx, f.hy] = this.toUnits(px, py);
      f.r = (Math.min(0.31, 0.16 + 0.05 * Math.sqrt(f.task.points)) * cell) / height;
      if (f.x === 0 && f.y === 0) {
        f.x = f.hx;
        f.y = f.hy;
      }
    });
  }

  /** Which floating task is under a pixel. */
  at(px: number, py: number): Float | null {
    const [x, y] = this.toUnits(px, py);
    return this.floats.find((f) => Math.hypot(f.x - x, f.y - y) < f.r * 1.15) ?? null;
  }

  /** Piece of the picture under a pixel: rings are read from the outside in. */
  pieceAt(px: number, py: number): string | null {
    const { picture } = this.layout;
    const d = Math.hypot(px - picture.x, py - picture.y);
    if (d > picture.r * 1.02) return null;
    const total = this.proven.reduce((s, p) => s + p.area, 0) || 1;
    let inner = total;
    for (const p of this.proven) {
      const outerR = picture.r * Math.sqrt(inner / total);
      inner -= p.area;
      const innerR = picture.r * Math.sqrt(Math.max(0, inner) / total);
      if (d <= outerR && d > innerR) return p.id;
    }
    return null;
  }

  pulse(px: number, py: number, power: number) {
    const [x, y] = this.toUnits(px, py);
    this.pulses.push({ x, y, at: this.t, power });
    if (this.pulses.length > 5) this.pulses.shift();
  }

  /** A drop thrown from one pixel to another. */
  fly(from: [number, number], to: [number, number], member: string | undefined, time: number, land: () => void) {
    if (this.still) {
      land();
      return;
    }
    this.flights.push({ id: `${this.t}`, from: this.toUnits(...from), to: this.toUnits(...to), at: this.t, time, ink: inkOf(member), high: 0.3, land });
  }

  frame(deltaMs: number) {
    const dt = this.still ? 0 : Math.min(0.033, deltaMs / 1000);
    this.t += dt;
    const { layout, state: s } = this;
    const { width, height } = layout;
    const ratio = Math.min(1.5, pixelRatio());
    this.cinema.resize(width * ratio, height * ratio);
    const discs: Disc[] = [];
    const balls: Ball[] = [];
    const waves: Wave[] = [];

    for (const f of this.floats) {
      f.grown += (1 - f.grown) * (this.still ? 1 : 1 - Math.exp(-dt * 5));
      if (!f.held) {
        const i = this.floats.indexOf(f);
        const gx = f.hx + Math.sin(this.t * 0.4 + i * 2.1) * 0.012;
        const gy = f.hy + Math.cos(this.t * 0.33 + i * 1.7) * 0.012;
        if (this.still) {
          f.x = gx;
          f.y = gy;
        } else {
          f.vx += ((gx - f.x) * 26 - f.vx * 6) * dt;
          f.vy += ((gy - f.y) * 26 - f.vy * 6) * dt;
          f.x += f.vx * dt;
          f.y += f.vy * dt;
        }
      }
      const p = clamp(f.task.progress ?? 0.1, 0.04, 1);
      const R = f.r * f.grown * (f.held ? 1.06 : 1) * (1 + 0.012 * Math.sin(this.t * 1.3 + f.hx * 20));
      const inks = f.task.assignees.length ? f.task.assignees.map((a) => inkOf(a.member)) : [C.bone];
      const rings = [{ r: R * Math.sqrt(1 - p), c: 0 }];
      inks.forEach((c) => rings.push({ r: (R * Math.sqrt(p)) / Math.sqrt(inks.length), c }));
      if (f.task.status === 'review') rings.push({ r: R * 0.24, c: C.bone });
      discs.push({ x: f.x, y: f.y, rings });
    }

    // The picture
    const [px, py] = this.toUnits(layout.picture.x, layout.picture.y);
    const total = this.proven.reduce((sum, d) => sum + d.area, 0) || 1;
    const unit = layout.picture.r / height / Math.sqrt(total);
    this.bloom += (1 - this.bloom) * (this.still ? 1 : 1 - Math.exp(-dt * 0.9));
    const rings = this.proven.map((d, i) => {
      d.shown += (1 - d.shown) * (this.still ? 1 : 1 - Math.exp(-dt * 3.2));
      return { r: unit * Math.sqrt(d.area) * easeOut(clamp(d.shown), 2) * (1 + 0.006 * Math.sin(this.t * 1.1 + i)), c: d.ink };
    });
    if (rings.length) discs.push({ x: px, y: py, rings });
    const R = layout.picture.r / height;
    s.petal = [5, R * 0.42 * smooth(span(this.bloom, 0.1, 0.9)), R * 0.065, Math.PI / 2];
    s.petalAt = [px, py, -R * 1.3, R * 0.72];
    s.vortices = [{ x: px, y: py, r: R * 0.62, a: 1.5 * this.bloom + 0.06 * Math.sin(this.t * 0.5) }];

    this.flights = this.flights.filter((f) => {
      const u = (this.t - f.at) / f.time;
      if (u >= 1) {
        this.pulses.push({ x: f.to[0], y: f.to[1], at: this.t, power: 0.5 });
        f.land();
        return false;
      }
      balls.push({ x: lerp(f.from[0], f.to[0], u), y: lerp(f.from[1], f.to[1], u), z: 0.03 + f.high * 4 * u * (1 - u), r: 0.036, ink: [f.ink, C.bone, f.ink], spin: u * 4 });
      return true;
    });
    for (const f of this.floats) {
      if (!f.held) continue;
      waves.push({ x: f.x, y: f.y, age: 0.22 + 0.02 * Math.sin(this.t * 8), power: Math.min(0.2, Math.hypot(f.vx, f.vy) * 0.2) });
    }
    this.pulses = this.pulses.filter((p) => this.t - p.at < 2.4);
    for (const p of this.pulses) waves.push({ x: p.x, y: p.y, age: this.t - p.at, power: p.power * Math.exp(-(this.t - p.at) * 1.7) });

    for (let c = 1; c <= 6; c += 1) {
      const goal = this.focus && c !== inkOf(this.focus) ? 1 : 0;
      this.dim[c] += (goal - this.dim[c]) * (this.still ? 1 : 1 - Math.exp(-dt * 9));
      s.palette[c] = mix(ON_WATER[c], DARK, this.dim[c] * 0.86);
    }
    s.drops = settle(discs);
    this.cinema.draw({ state: s, shot: topShot(), look: { relief: 0.42, gloss: 0.2, vignette: 0.1 }, balls, waves: waves.slice(-5) }, this.t);
    reportFrame(deltaMs / 1000);
  }

  dispose() {
    this.cinema.dispose();
  }
}
