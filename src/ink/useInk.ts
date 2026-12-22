import { gsap } from 'gsap';
import { useEffect, useRef, type RefObject } from 'react';
import { lightDevice } from './device.ts';
import { whenIdle } from './idle.ts';
import { Marble, type InkState, type Rect, type View } from './Marble.ts';
import { pixelRatio, reducedMotion, reportFrame, skipFrame, softwareDrawing } from './quality.ts';

export interface InkFrame {
  // elapsed visible seconds (0 under reduced motion)
  t: number;
  dt: number;
  // device px
  w: number;
  h: number;
  // device px per css px
  ratio: number;
  marble: Marble;
}

export interface InkScene {
  // called each visible frame; return state/views to render
  frame(f: InkFrame): InkState | View[] | null;
  start?(el: HTMLCanvasElement): void | (() => void);
}

interface Options {
  // multiplier on shared adaptive dpr
  scale?: number;
  // intersectionobserver rootmargin for prewarming
  margin?: string;
  // pause rendering when returning false
  running?: () => boolean;
  // logical sub-rect in css px from bottom-left when ink overflows
  rect?: () => Rect | null;
}

// offscreen timeouts (seconds) before shrinking buffer or sleeping context
const SMALL = 4;
const ASLEEP = 7;

// mounts an ink scene on a canvas with idle init, visibility gating, and adaptive dpr
export function useInk<T extends InkScene>(ref: RefObject<HTMLCanvasElement | null>, make: () => T, options: Options = {}): RefObject<T> {
  const scene = useRef<T>(null as unknown as T);
  scene.current ??= make();
  const { scale = 1, margin = '70% 0px' } = options;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const still = reducedMotion();
    const light = lightDevice();
    let marble: Marble | null = null;
    let nearby = false;
    let visible = false;
    let hidden = 0;
    let t = 0;
    let box = { w: 0, h: 0 };
    let stop: void | (() => void);
    let disposed = false;

    const prepare = () => {
      if (marble || disposed) return;
      try {
        marble = new Marble(canvas);
      } catch {
        canvas.dataset.inkFailed = '';
        return;
      }
      stop = scene.current.start?.(canvas);
    };

    const draw = (dt: number) => {
      const s = scene.current;
      if (!marble) return;
      const ratio = pixelRatio() * scale;
      marble.resize(box.w * ratio, box.h * ratio);
      const r = options.rect?.();
      const rect = r ? { x: r.x * ratio, y: r.y * ratio, w: r.w * ratio, h: r.h * ratio } : undefined;
      const out = s.frame({ t, dt, w: rect?.w ?? canvas.width, h: rect?.h ?? canvas.height, ratio, marble });
      if (!out) return;
      if (Array.isArray(out)) marble.drawViews(out, t);
      else marble.draw(out, t, rect);
    };

    const tick = (_time: number, deltaMs: number) => {
      if (!marble) return;
      if (!visible) {
        hidden += deltaMs / 1000;
        if (hidden > SMALL && canvas.width > 2 && !options.running) marble.resize(1, 1);
        if (light && !nearby && hidden > ASLEEP && !options.running) marble.sleep();
        // continue async shader init while offscreen
        else if (hidden < 60) marble.prepare();
        return;
      }
      hidden = 0;
      if (options.running && !options.running()) return;
      // wait until shaders are compiled before advancing t
      if (!marble.prepare()) {
        if (marble.broken) canvas.dataset.inkFailed = '';
        return;
      }
      if (box.w === 0) return;
      if (skipFrame()) return;
      const dt = Math.min(0.05, deltaMs / 1000) * (softwareDrawing() ? 2 : 1);
      if (!still) {
        t += dt;
        reportFrame(deltaMs / 1000);
      }
      draw(still ? 0 : dt);
    };

    // track size via resizeobserver to avoid per-frame layout reads
    const sizes = new ResizeObserver((entries) => {
      const r = entries[entries.length - 1].contentRect;
      box = { w: r.width, h: r.height };
    });
    sizes.observe(canvas);
    const near = new IntersectionObserver(
      (entries) => {
        nearby = entries[entries.length - 1].isIntersecting;
        if (!nearby) return;
        if (marble) marble.rouse();
        else prepare();
      },
      { rootMargin: margin },
    );
    const onScreen = new IntersectionObserver(
      (entries) => {
        visible = entries[entries.length - 1].isIntersecting;
      },
      { rootMargin: '4% 0px' },
    );
    near.observe(canvas);
    onScreen.observe(canvas);
    // skip idle prewarm on low-power devices; wait for near-viewport observer
    const forget = light ? () => undefined : whenIdle(prepare);
    gsap.ticker.add(tick);

    return () => {
      disposed = true;
      forget();
      sizes.disconnect();
      near.disconnect();
      onScreen.disconnect();
      gsap.ticker.remove(tick);
      if (stop) stop();
      marble?.dispose();
    };
    // intentionally mount-only; scene instance owns its state
  }, []);

  return scene;
}
