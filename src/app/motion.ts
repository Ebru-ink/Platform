import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { reducedMotion } from '../ink/quality.ts';

gsap.registerPlugin(useGSAP, SplitText);
gsap.defaults({ ease: 'expo.out', duration: 0.8 });

export { gsap, reducedMotion, SplitText, useGSAP };

/** Letters rise out of their lines. */
export function rise(target: Element | null, delay = 0, stagger = 0.016) {
  if (!target || reducedMotion()) return;
  const split = new SplitText(target, { type: 'lines,words,chars', linesClass: 'mask-line', mask: 'lines' });
  gsap.from(split.chars, { yPercent: 120, rotate: 6, transformOrigin: '0% 100%', stagger, duration: 0.95, delay });
}
