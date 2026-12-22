import type { Drop } from '../ink/Marble.ts';

// concentric drops at a target position
export interface Disc {
  x: number;
  y: number;
  rings: { r: number; c: number }[];
}

// pre-offsets earlier discs so later drops push them into their target positions
export function settle(discs: Disc[]): Drop[] {
  const spots = discs.map((d) => ({ x: d.x, y: d.y, area: d.rings.reduce((s, r) => s + r.r * r.r, 0) }));
  for (let g = discs.length - 2; g >= 0; g -= 1) {
    let { x, y } = discs[g];
    for (let h = discs.length - 1; h > g; h -= 1) {
      const dx = x - spots[h].x;
      const dy = y - spots[h].y;
      const k = Math.sqrt(Math.max(0.02, 1 - spots[h].area / Math.max(1e-6, dx * dx + dy * dy)));
      x = spots[h].x + dx * k;
      y = spots[h].y + dy * k;
    }
    spots[g].x = x;
    spots[g].y = y;
  }
  return discs.flatMap((d, i) => d.rings.map((r) => ({ x: spots[i].x, y: spots[i].y, r: r.r, c: r.c })));
}
