import type { InkState, Rect, RGB } from '../ink/Marble.ts';
import { noteRenderer } from '../ink/quality.ts';
import { Build, Field, INK_UNIFORMS, InkUpload, locate, type Locations, triangle } from '../ink/uniforms.ts';
import { CINEMA_FRAG, MAX_BALLS, MAX_WAVES, VERT } from './lit.ts';

export interface Shot {
  /** Camera position: the bath is the plane z = 0, one unit is the height of a top-down frame. */
  eye: [number, number, number];
  at: [number, number, number];
  /** Focal length in screen heights; 1.2 is a normal lens. */
  lens: number;
  roll: number;
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  r: number;
  /** Palette indices from the outside in. */
  ink: [number, number, number];
  spin: number;
}

export interface Wave {
  x: number;
  y: number;
  age: number;
  power: number;
}

export interface Plate {
  canvas: HTMLCanvasElement;
  /** Changes whenever the canvas was drawn again. */
  version: number;
  x: number;
  y: number;
  w: number;
  h: number;
  color: RGB;
  opacity: number;
  over: boolean;
}

export interface Look {
  relief: number;
  gloss: number;
  fog: number;
  vignette: number;
  focus: number;
  blur: number;
  fogColor: RGB;
}

export const LOOK: Look = { relief: 0.5, gloss: 0.22, fog: 0, vignette: 0.16, focus: 1, blur: 0, fogColor: [0.031, 0.031, 0.051] };

const NAMES = [
  ...INK_UNIFORMS, 'uRect', 'uEye', 'uCam', 'uLens', 'uLook', 'uFocus', 'uFog', 'uBall', 'uBallInk', 'uBalls', 'uWave', 'uText', 'uTextAt', 'uTextInk', 'uTextOver',
] as const;

export interface Frame {
  state: InkState;
  shot: Shot;
  look?: Partial<Look>;
  balls?: Ball[];
  waves?: Wave[];
  plate?: Plate | null;
  /** Everything moves slowly: every second frame is enough, and the machine stays cool. */
  calm?: boolean;
}

/** Straight down on the bath, so that one unit fills the height of the screen. */
export const topShot = (x = 0, y = 0, scale = 1, lens = 1.2, roll = 0): Shot => ({ eye: [x, y, lens * scale], at: [x, y, 0], lens, roll });

export class Cinema {
  readonly canvas: HTMLCanvasElement;
  lost = false;
  /** The shader could not be built here. */
  broken = false;
  private gl: WebGL2RenderingContext;
  private build!: Build;
  private field!: Field;
  private loc: Locations<(typeof NAMES)[number]> | null = null;
  private data = new InkUpload();
  private balls = new Float32Array(MAX_BALLS * 4);
  private ballInk = new Float32Array(MAX_BALLS * 4);
  private waves = new Float32Array(MAX_WAVES * 4);
  private cam = new Float32Array(9);
  private text: WebGLTexture | null = null;
  private textVersion = -1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    noteRenderer(gl);
    this.start();
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  private onLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
  };

  private onRestored = () => {
    this.lost = false;
    this.start();
  };

  private start() {
    const { gl } = this;
    this.loc = null;
    triangle(gl);
    this.field = new Field(gl);
    this.build = new Build(gl, VERT, CINEMA_FRAG);
    gl.clearColor(0, 0, 0, 0);
  }

  /** Moves on with whatever the driver has finished. True once there is something to film with. */
  prepare(): boolean {
    if (this.lost || this.broken) return false;
    if (this.loc) return true;
    try {
      if (!this.field.ready || !this.build.ready) return false;
    } catch (error) {
      this.broken = true;
      console.warn('ebru: the film could not be built here.', error);
      return false;
    }
    const { gl } = this;
    this.loc = locate(gl, this.build.program, NAMES);
    gl.useProgram(this.build.program);
    gl.uniform1i(this.loc.uText, 1);
    gl.activeTexture(gl.TEXTURE1);
    this.text = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.text);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    this.textVersion = -1;
    gl.disable(gl.BLEND);
    // One pixel of nothing, so the first real picture finds everything in place.
    gl.viewport(0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  resize(width: number, height: number) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private sendPlate(plate: Plate) {
    const { gl } = this;
    if (plate.version === this.textVersion) return;
    this.textVersion = plate.version;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.text);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, plate.canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }

  /** Returns false while there is nothing to draw with yet. The picture goes on around `rect`, when there is one. */
  draw({ state, shot, look, balls = [], waves = [], plate }: Frame, time: number, rect: Rect = { x: 0, y: 0, w: this.canvas.width, h: this.canvas.height }): boolean {
    if (!this.prepare()) return false;
    const { gl, canvas } = this;
    const loc = this.loc!;
    const L = { ...LOOK, ...look };
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(this.build.program);
    this.data.send(gl, loc, state, time);

    const f = norm(sub(shot.at, shot.eye));
    const up: V = Math.abs(f[2]) > 0.9995 ? [0, 1, 0] : [0, 0, 1];
    let r = norm(cross(f, up));
    let u = cross(r, f);
    const c = Math.cos(shot.roll);
    const s = Math.sin(shot.roll);
    const r2: V = [r[0] * c + u[0] * s, r[1] * c + u[1] * s, r[2] * c + u[2] * s];
    u = [u[0] * c - r[0] * s, u[1] * c - r[1] * s, u[2] * c - r[2] * s];
    r = r2;
    this.cam.set([...r, ...u, ...f]);

    gl.uniform4f(loc.uRect, rect.x, rect.y, rect.w, rect.h);
    gl.uniform3fv(loc.uEye, shot.eye);
    gl.uniformMatrix3fv(loc.uCam, false, this.cam);
    gl.uniform1f(loc.uLens, shot.lens);
    gl.uniform4f(loc.uLook, L.relief, L.gloss, L.fog, L.vignette);
    gl.uniform2f(loc.uFocus, L.focus, L.blur);
    gl.uniform3fv(loc.uFog, L.fogColor as unknown as number[]);
    const n = Math.min(MAX_BALLS, balls.length);
    for (let i = 0; i < n; i += 1) {
      const b = balls[i];
      this.balls.set([b.x, b.y, b.z, b.r], i * 4);
      this.ballInk.set([...b.ink, b.spin], i * 4);
    }
    gl.uniform1i(loc.uBalls, n);
    gl.uniform4fv(loc.uBall, this.balls);
    gl.uniform4fv(loc.uBallInk, this.ballInk);
    this.waves.fill(0);
    waves.slice(-MAX_WAVES).forEach((w, i) => this.waves.set([w.x, w.y, w.age, w.power], i * 4));
    gl.uniform4fv(loc.uWave, this.waves);
    if (plate && plate.opacity > 0.001) {
      this.sendPlate(plate);
      gl.uniform4f(loc.uTextAt, plate.x, plate.y, plate.w, plate.h);
      gl.uniform4f(loc.uTextInk, plate.color[0], plate.color[1], plate.color[2], plate.opacity);
      gl.uniform1f(loc.uTextOver, plate.over ? 1 : 0);
    } else {
      gl.uniform4f(loc.uTextInk, 0, 0, 0, 0);
      gl.uniform1f(loc.uTextOver, 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    // A canvas that stays on the page may be used again; only a removed one gives its context back.
    const { gl, canvas } = this;
    window.setTimeout(() => {
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
    }, 0);
  }
}

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V): V => {
  const d = Math.hypot(...a) || 1;
  return [a[0] / d, a[1] / d, a[2] / d];
};

/** Keyframed values: [time, value] pairs, eased between. */
export type Keys = [number, number][];
export function at(keys: Keys, t: number, ease: (u: number) => number = (u) => u * u * (3 - 2 * u)): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i += 1) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t <= t1) return v0 + (v1 - v0) * ease((t - t0) / (t1 - t0));
  }
  return keys[keys.length - 1][1];
}

/** The same through a smooth curve (Catmull–Rom in time), for cameras that must not stop at every key. */
export function glide(keys: Keys, t: number): number {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (t > keys[i + 1][0]) i += 1;
  const slope = (k: number) => (k <= 0 || k >= n - 1 ? 0 : (keys[k + 1][1] - keys[k - 1][1]) / (keys[k + 1][0] - keys[k - 1][0]));
  const [t0, v0] = keys[i];
  const [t1, v1] = keys[i + 1];
  const h = t1 - t0;
  const u = (t - t0) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * slope(i) + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * h * slope(i + 1);
}

let plates = 0;

/** Draws words once, white on black, ready to be printed on the water. */
export function makePlate(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void, init: Omit<Plate, 'canvas' | 'version'>): Plate {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, width, height);
  c.fillStyle = '#fff';
  draw(c);
  plates += 1;
  return { canvas, version: plates, ...init };
}

export function redrawPlate(plate: Plate, draw: (c: CanvasRenderingContext2D) => void) {
  const c = plate.canvas.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, plate.canvas.width, plate.canvas.height);
  c.fillStyle = '#fff';
  draw(c);
  plates += 1;
  plate.version = plates;
}

/** Where a point of the scene appears on a frame of the given size; null behind the camera. */
export function project(shot: Shot, p: V, width: number, height: number): { x: number; y: number; k: number } | null {
  const f = norm(sub(shot.at, shot.eye));
  const up: V = Math.abs(f[2]) > 0.9995 ? [0, 1, 0] : [0, 0, 1];
  const r = norm(cross(f, up));
  const u = cross(r, f);
  const c = Math.cos(shot.roll);
  const s = Math.sin(shot.roll);
  const d = sub(p, shot.eye);
  const dot = (a: V) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const z = dot(f);
  if (z < 0.02) return null;
  const a = dot(r);
  const b = dot(u);
  const k = shot.lens / z;
  return { x: width / 2 + (a * c + b * s) * k * height, y: height / 2 - (b * c - a * s) * k * height, k };
}
