// The texts of the admin. The English text is the key, so English needs no file; every other
// language has one file per area in ./locales/<code>/. The language is read once, before any module
// writes a text, so changing it loads the page again

import i18next from 'i18next';
import { ADMIN_LANGUAGES, type AdminLanguage } from '@pagepress/types';

/** Each in its own language */
export const ADMIN_LANGUAGE_NAMES: Record<AdminLanguage, string> = { en: 'English', de: 'Deutsch' };

const STORAGE_KEY = 'pagepress-admin-language';

type Texts = Record<string, string>;

const files = import.meta.glob<Texts>('./locales/*/*.json', { eager: true, import: 'default' });

/** The texts of one language from all its files */
export function textsOf(language: string): Texts {
  return Object.assign({}, ...Object.entries(files)
    .filter(([path]) => path.startsWith(`./locales/${language}/`))
    .map(([, texts]) => texts)) as Texts;
}

function stored(): AdminLanguage {
  try {
    const value = globalThis.localStorage?.getItem(STORAGE_KEY);
    return ADMIN_LANGUAGES.find((one) => one === value) ?? 'en';
  } catch {
    return 'en';
  }
}

export const adminLanguage: AdminLanguage = stored();

void i18next.init({
  lng: adminLanguage,
  fallbackLng: false,
  initAsync: false,
  resources: { de: { translation: textsOf('de') } },
  // The keys are sentences
  keySeparator: false,
  nsSeparator: false,
  // React escapes what it writes
  interpolation: { escapeValue: false },
});

/** For dates and numbers. English keeps the format of the browser */
export const dateLocale = adminLanguage === 'en' ? undefined : adminLanguage;

if (typeof document !== 'undefined') document.documentElement.lang = adminLanguage;

export function t(key: string, values?: Record<string, unknown>): string {
  return i18next.t(key, { ...values, defaultValue: key }) as string;
}

/** Translations that a plugin brings for its own screens */
export function addTranslations(language: string, texts: Texts): void {
  i18next.addResourceBundle(language, 'translation', texts, true, false);
}

/** Remember the choice of the user. Loads the page again when it is another language; no choice changes nothing */
export function applyAdminLanguage(language: string | null | undefined): void {
  const next = ADMIN_LANGUAGES.find((one) => one === language);
  if (!next || next === adminLanguage) return;
  localStorage.setItem(STORAGE_KEY, next);
  window.location.reload();
}
