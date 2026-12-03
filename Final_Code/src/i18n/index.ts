import { en, type Strings } from './en';

/**
 * Minimal i18n layer. All navigation labels and section headings are looked up here
 * so a new language only needs a new dictionary with the same keys (type-checked
 * against `Strings`) and an entry in LANGUAGES.
 */
export const LANGUAGES: { code: string; name: string; strings: Strings }[] = [{ code: 'en', name: 'English', strings: en }];

let current: Strings = en;

export function setLanguage(code: string) {
  current = LANGUAGES.find((l) => l.code === code)?.strings ?? en;
}

export function t(key: keyof Strings): string {
  return current[key] ?? en[key];
}
