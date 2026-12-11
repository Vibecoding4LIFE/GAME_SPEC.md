import { de } from './de';
import { en } from './en';

export type Lang = 'de' | 'en';
let lang: Lang = 'de';
export const setLang = (l: Lang): void => { lang = l; };
export const getLang = (): Lang => lang;

/** t('key', {name: 'Lisa'}) replaces {name}. Falls back to German, then to the key itself. */
export function t(key: string, vars?: Record<string, string | number>): string {
  const s = (lang === 'en' ? (en as Record<string, string>)[key] : undefined) ?? (de as Record<string, string>)[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`)) : s;
}
