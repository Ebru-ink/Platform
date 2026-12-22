import { Marble } from './Marble.ts';

// shared offscreen webgl2 canvas for one-shot texture bakes to stay within mobile context limits
let sheet: Marble | null = null;
let users = 0;

export function takeSheet(): Marble {
  sheet ??= new Marble(document.createElement('canvas'), { preserve: true });
  users += 1;
  return sheet;
}

export function leaveSheet() {
  users -= 1;
  window.setTimeout(() => {
    if (users > 0 || !sheet) return;
    sheet.dispose();
    sheet = null;
  }, 12000);
}

// grow-only resize to avoid frequent reallocation; returns current height
export function roomFor(m: Marble, width: number, height: number): number {
  const { canvas } = m;
  if (canvas.width < width || canvas.height < height) m.resize(Math.max(canvas.width, Math.ceil(width)), Math.max(canvas.height, Math.ceil(height)));
  return canvas.height;
}
