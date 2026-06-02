import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setLocale, getLocale, LangCode, SUPPORTED_LANGUAGES } from '../i18n';

const STORAGE_KEY = '@mover:lang';

interface LanguageState {
  lang: LangCode;
  ready: boolean;
  /** Load persisted language from AsyncStorage and apply it. Call once at app boot. */
  hydrate: () => Promise<void>;
  /** Change language, persist, and trigger any subscribers to re-render. */
  setLanguage: (code: LangCode) => Promise<void>;
}

export const useLanguageStore = create<LanguageState>((set, get) => ({
  lang: getLocale(),
  ready: false,
  hydrate: async () => {
    try {
      const stored = (await AsyncStorage.getItem(STORAGE_KEY)) as LangCode | null;
      if (stored && SUPPORTED_LANGUAGES.some((l) => l.code === stored)) {
        setLocale(stored);
        set({ lang: stored, ready: true });
        return;
      }
    } catch {}
    set({ ready: true });
  },
  setLanguage: async (code: LangCode) => {
    setLocale(code);
    set({ lang: code });
    try {
      await AsyncStorage.setItem(STORAGE_KEY, code);
    } catch {}
  },
}));

/** Returns the translator function bound to the current language. Use in components
 * to opt into re-render on language change.
 *  const { t, lang } = useT();
 *  <Text>{t('common.save')}</Text>
 */
export const useT = () => {
  const lang = useLanguageStore((s) => s.lang);
  const { t } = require('../i18n');
  return { t, lang };
};
