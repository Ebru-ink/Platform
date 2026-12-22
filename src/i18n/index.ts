import { ar } from './ar.ts';
import { en } from './en.ts';

// supported locales (en is the key source)
export type Lang = 'en' | 'ar';
export type Key = keyof typeof en;

const DICTIONARIES: Record<Lang, Record<Key, string>> = { en, ar };
const STORE = 'ebru.lang';

// bidi isolate characters so interpolated text keeps its own direction
const FSI = '⁨';
const PDI = '⁩';
const isolate = (v: string | number) => (typeof v === 'string' && /\p{L}/u.test(v) ? FSI + v + PDI : String(v));

// looks up a key and interpolates vars with bidi isolation
export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let text = DICTIONARIES[lang][key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, isolate(v));
  return text;
}

// strips invisible bidi isolate characters for plain data
export const plain = (text: string) => text.replace(/[⁦-⁩]/g, '');

// reads saved locale or falls back to browser language
export function startingLang(): Lang {
  try {
    const saved = localStorage.getItem(STORE);
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // ignore storage errors in private mode
  }
  return navigator.language.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

// updates document lang/dir and optionally persists to localstorage
export function applyLang(lang: Lang, remember = true): void {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  if (!remember) return;
  try {
    localStorage.setItem(STORE, lang);
  } catch {
    // ignore storage errors
  }
}

// force latin digits for arabic dates to match numbers across the ui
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

// e.g. "sat 12 dec"
export const formatDay = (lang: Lang, iso: string) => format(lang, iso, { weekday: 'short', day: 'numeric', month: 'short' });

// e.g. "sat 12"
export const formatShortDay = (lang: Lang, iso: string) => format(lang, iso, { weekday: 'short', day: 'numeric' });

// e.g. "12 dec"
export const formatDayMonth = (lang: Lang, iso: string) => format(lang, iso, { day: 'numeric', month: 'short' });

// e.g. "saturday"
export const formatWeekday = (lang: Lang, iso: string) => format(lang, iso, { weekday: 'long' });

// localized conjunction list formatter
export function formatList(lang: Lang, items: string[]): string {
  return new Intl.ListFormat(LOCALE[lang], { style: 'long', type: 'conjunction' }).format(items);
}
