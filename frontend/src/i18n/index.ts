import { I18n } from 'i18n-js';
import * as Localization from 'expo-localization';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import pt from './locales/pt.json';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'es', label: 'Spanish', native: 'Español' },
  { code: 'fr', label: 'French', native: 'Français' },
  { code: 'pt', label: 'Portuguese', native: 'Português' },
] as const;

export type LangCode = (typeof SUPPORTED_LANGUAGES)[number]['code'];

const i18n = new I18n({ en, es, fr, pt });

// Defaults: device locale if supported, else English. Fallback chain → English.
i18n.enableFallback = true;
i18n.defaultLocale = 'en';

const detectInitial = (): LangCode => {
  try {
    const tag = (Localization.getLocales?.()?.[0]?.languageCode || 'en').toLowerCase();
    const found = SUPPORTED_LANGUAGES.find((l) => l.code === tag);
    return (found?.code as LangCode) || 'en';
  } catch {
    return 'en';
  }
};

i18n.locale = detectInitial();

export const setLocale = (code: LangCode) => {
  i18n.locale = code;
};

export const getLocale = (): LangCode => i18n.locale as LangCode;

/** Translate helper. Returns the key itself if missing in every locale. */
export const t = (key: string, options?: Record<string, any>): string => {
  return i18n.t(key, { defaultValue: key, ...options });
};

export default i18n;
