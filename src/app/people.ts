import { HEX, MEMBER_INK, onInk, type InkName } from '../brand/palette.ts';
import { team } from '../data/atlas.ts';

/** A person as the interface draws them: their ink, and a portrait. */
export interface Person {
  id: string;
  name: string;
  first: string;
  role: string;
  ink: InkName;
  hex: string;
  text: string;
  portrait: string;
}

/** Portraits are paper collages of nobody in particular. */
const CAMEO: Record<string, number> = { laila: 3, omar: 4, nour: 11, youssef: 1, karim: 12 };

/** The sample team. The open workspace's people are in the store (usePeople). */
export const demoPeople: Person[] = team.members.map((m) => ({
  id: m.id,
  name: m.name,
  first: m.first,
  role: m.role,
  ink: MEMBER_INK[m.id] as InkName,
  hex: HEX[MEMBER_INK[m.id]],
  text: onInk(MEMBER_INK[m.id]),
  portrait: `./ebru/show/cameo-${CAMEO[m.id]}.webp`,
}));

/** Finds a person in a list. */
export const personIn = (people: Person[], id: string | undefined): Person | undefined => people.find((p) => p.id === id);

/** How many portraits a person can choose from. */
export const PORTRAITS = 12;

export const portraitUrl = (n: number) => `./ebru/show/cameo-${n}.webp`;

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The letters a person goes by: the first of their first and last names ("mohamed.a.magdy" is MM). */
export function initialsOf(name: string): string {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return '?';
  return (Array.from(words[0])[0] + (words.length > 1 ? Array.from(words[words.length - 1])[0] : '')).toUpperCase();
}

/**
 * A person who has not chosen a picture is their initials in their ink: ebru never chooses a portrait for anyone, so it
 * never shows a boy as a girl or the other way round. Drawn as an image, so every place that shows faces takes it.
 */
export function initialsPortrait(name: string, hex: string, text: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 190 252"><rect width="190" height="252" fill="${hex}"/>` +
    `<text x="95" y="126" dy="0.35em" text-anchor="middle" font-family="system-ui,'Segoe UI',sans-serif" font-size="80" font-weight="700" fill="${text}">${xml(initialsOf(name))}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
