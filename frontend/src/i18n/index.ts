import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en.json";
import te from "./locales/te.json";
import hi from "./locales/hi.json";

export const LANG_STORAGE_KEY = "campus360_lang";
export type SupportedLang = "en" | "te" | "hi";

function getInitialLanguage(): SupportedLang {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "en" || saved === "te" || saved === "hi") {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return "en";
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    te: { translation: te },
    hi: { translation: hi },
  },
  lng: getInitialLanguage(),
  fallbackLng: "en",
  interpolation: {
    escapeValue: false,
  },
});

export function setAppLanguage(lang: SupportedLang): void {
  i18n.changeLanguage(lang);
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage access errors
  }
}

if (typeof document !== "undefined") document.documentElement.lang = i18n.language;

export default i18n;
