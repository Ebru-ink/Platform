// s-shaped comb displacement curve matching the glsl cusp()
export function pull(x: number): number {
  const f = Math.abs(x - Math.floor(x) - 0.5) * 2;
  return Math.exp(-3.2 * (1 - f)) * 1.04 - Math.exp(-3.2 * f) * 1.04;
}
