import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { reducedMotion } from '../ink/quality.ts';

gsap.registerPlugin(useGSAP, SplitText);
gsap.defaults({ ease: 'expo.out', duration: 0.8 });

export { gsap, reducedMotion, SplitText, useGSAP };

/** Arabic letters join, and mixed lines need the browser's own ordering: they move a whole line at a time. */
const JOINED = /[؀-ۿݐ-ݿࢠ-ࣿ]/;

/** Letters rise out of their lines; in Arabic, the lines rise whole. */
export function rise(target: Element | null, delay = 0, stagger = 0.016) {
  if (!target || reducedMotion()) return;
  if (JOINED.test(target.textContent ?? '') || getComputedStyle(target).direction === 'rtl') {
    const lines = new SplitText(target, { type: 'lines', linesClass: 'mask-line', mask: 'lines' });
    gsap.from(lines.lines, { yPercent: 110, stagger: 0.08, duration: 0.95, delay });
    return;
  }
  const split = new SplitText(target, { type: 'lines,words,chars', linesClass: 'mask-line', mask: 'lines' });
  gsap.from(split.chars, { yPercent: 120, rotate: 6, transformOrigin: '0% 100%', stagger, duration: 0.95, delay });
}
