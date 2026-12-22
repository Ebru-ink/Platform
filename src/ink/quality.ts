import { lightDevice } from './device.ts';

// shared adaptive resolution ladder with hysteresis to avoid dpr oscillation
const STEPS = [0.34, 0.45, 0.55, 0.7, 0.85, 1, 1.25, 1.5, 1.75];
// software rendering bounds
const SOFT_START = 0.45;
const SOFT_CEILING = 0.7;
// hardware rendering floor, dropping lower only on sustained stalls
const HARD_FLOOR = 1;
const CRAWL_FLOOR = 0.7;
const CRAWL = 0.045;
// mobile/low-power caps
const LIGHT = { floor: 0.85, start: 1.25, ceiling: 1.5 };

let index = -1;
let stageScale = 1;
let soft: boolean | null = null;

// scale factor when the stage is css-downscaled
export function setStageScale(k: number) {
  stageScale = k;
}

let held = 0;

// lock dpr for high-res exports (e.g. pdf)
export function holdRatio(r: number) {
  held = r;
}

let ceiling = -1;
let floor = 0;
let slow = 0;
let calm = 0;
let crawl = 0;
// cooldown frames before stepping resolution back up; doubles on stalls
let patience = 300;

const listeners = new Set<() => void>();

function init() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  const light = lightDevice();
  const most = soft ? SOFT_CEILING : light ? Math.min(dpr, LIGHT.ceiling) : dpr;
  ceiling = STEPS.reduce((best, s, i) => (s <= most + 0.01 ? i : best), 0);
  floor = soft ? 0 : Math.min(ceiling, STEPS.indexOf(light ? LIGHT.floor : HARD_FLOOR));
  // cap initial dpr at 1.5 since ink edges are analytically antialiased
  index = soft ? STEPS.indexOf(SOFT_START) : Math.min(ceiling, STEPS.indexOf(light ? LIGHT.start : 1.5));
}

// detect software renderers from the first webgl2 context
export function noteRenderer(gl: WebGL2RenderingContext) {
  if (soft !== null) return;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  soft = /swiftshader|basic render|\bwarp\b|software|llvmpipe/i.test(name);
  index = -1;
  if (soft) listeners.forEach((f) => f());
}

export const softwareDrawing = () => soft === true;

// invoke callback now or once software rendering is detected
export function onSoftware(f: () => void): () => void {
  if (soft) f();
  listeners.add(f);
  return () => listeners.delete(f);
}

export function pixelRatio(): number {
  if (held) return held * stageScale;
  if (index < 0) init();
  return STEPS[index] * stageScale;
}

// update adaptive resolution state with frame delta (seconds)
export function reportFrame(dt: number) {
  if (index < 0) init();
  // skip spikes from tab switches or backgrounded frames
  if (dt > 0.25 || document.hidden) return;
  const budget = soft ? 0.042 : 0.0225;
  if (dt > budget) {
    slow = Math.min(60, slow + (dt > budget * 1.5 ? 2 : 1));
    calm = 0;
  } else {
    slow = Math.max(0, slow - 0.6);
    calm += 1;
  }
  crawl = dt > CRAWL ? crawl + 1 : Math.max(0, crawl - 0.5);
  if (slow > 36 && index > floor) {
    index -= 1;
    slow = 0;
    calm = 0;
    crawl = 0;
  } else if (!soft && crawl > 40 && index > STEPS.indexOf(CRAWL_FLOOR)) {
    index -= 1;
    crawl = 0;
    calm = 0;
    patience = Math.min(4800, patience * 2);
  } else if (calm > (index < floor ? patience : 1500) && index < ceiling) {
    index += 1;
    calm = 0;
  }
}

let beat = 0;
// halve frame rate under software rendering
export function skipFrame(): boolean {
  if (!soft) return false;
  return beat % 2 === 1;
}

if (typeof window !== 'undefined') {
  const count = () => {
    beat += 1;
    requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
