import { ar } from './ar.ts';
import { en } from './en.ts';

/** The languages ebru speaks. English is the source; Arabic must have every key (TypeScript checks it). */
export type Lang = 'en' | 'ar';
export type Key = keyof typeof en;

const DICTIONARIES: Record<Lang, Record<Key, string>> = { en, ar };
const STORE = 'ebru.lang';

// Names and titles people wrote keep their own direction inside a sentence of the other language ("Omar" in Arabic).
const FSI = '⁨';
const PDI = '⁩';
const isolate = (v: string | number) => (typeof v === 'string' && /\p{L}/u.test(v) ? FSI + v + PDI : String(v));

/** A sentence in the language, with {name} placeholders filled in; words in a placeholder keep their own direction. */
export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let text = DICTIONARIES[lang][key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, isolate(v));
  return text;
}

/** A translated sentence that becomes data (a task's title): without the invisible direction marks. */
export const plain = (text: string) => text.replace(/[⁦-⁩]/g, '');

/** The language this device used last, or the browser's. */
export function startingLang(): Lang {
  try {
    const saved = localStorage.getItem(STORE);
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // Private mode: fall back to the browser.
  }
  return navigator.language.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

/** Sets the page's language and direction, and remembers the choice on this device unless told not to. */
export function applyLang(lang: Lang, remember = true): void {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  if (!remember) return;
  try {
    localStorage.setItem(STORE, lang);
  } catch {
    // The choice still holds until the page closes.
  }
}

/** Arabic dates keep the same digits as every other number on screen. */
const LOCALE: Record<Lang, string> = { en: 'en-GB', ar: 'ar-EG-u-nu-latn' };
const formats = new Map<string, Intl.DateTimeFormat>();

function format(lang: Lang, iso: string, style: Intl.DateTimeFormatOptions): string {
  const key = `${lang}${JSON.stringify(style)}`;
  let f = formats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE[lang], { ...style, timeZone: 'UTC' });
    formats.set(key, f);
  }
  const [y, m, d] = iso.split('-').map(Number);
  return f.format(new Date(Date.UTC(y, m - 1, d)));
}

/** "Sat 12 Dec" */
export const formatDay = (lang: Lang, iso: string) => format(lang, iso, { weekday: 'short', day: 'numeric', month: 'short' });

/** "Sat 12" */
export const formatShortDay = (lang: Lang, iso: string) => format(lang, iso, { weekday: 'short', day: 'numeric' });

/** "12 Dec" */
export const formatDayMonth = (lang: Lang, iso: string) => format(lang, iso, { day: 'numeric', month: 'short' });

/** "Saturday" */
export const formatWeekday = (lang: Lang, iso: string) => format(lang, iso, { weekday: 'long' });

/** "A, B and C" in the language's own way. */
export function formatList(lang: Lang, items: string[]): string {
  return new Intl.ListFormat(LOCALE[lang], { style: 'long', type: 'conjunction' }).format(items);
}
