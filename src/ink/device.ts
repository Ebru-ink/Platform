// detect low-power or touch devices to skip prewarming and release offscreen contexts
interface Hints {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

let known: boolean | null = null;

export function lightDevice(): boolean {
  if (known === null) {
    const n = navigator as Navigator & Hints;
    known = window.matchMedia('(pointer: coarse)').matches || (n.deviceMemory ?? 8) <= 2 || (navigator.hardwareConcurrency || 8) <= 2 || n.connection?.saveData === true;
  }
  return known;
}
