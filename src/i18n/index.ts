import { ar } from './ar.ts';
import { en } from './en.ts';

/** The languages ebru speaks. English is the source; Arabic must have every key (TypeScript checks it). */
export type Lang = 'en' | 'ar';
export type Key = keyof typeof en;

const DICTIONARIES: Record<Lang, Record<Key, string>> = { en, ar };
const STORE = 'ebru.lang';

/** A sentence in the language, with {name} placeholders filled in. */
export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let text = DICTIONARIES[lang][key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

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

/** Numbers and dates written the way the language writes them. */
export function formatDay(lang: Lang, iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}
