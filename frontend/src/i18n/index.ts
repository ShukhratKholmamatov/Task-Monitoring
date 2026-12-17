import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { Lang } from "@/lib/types";
import { S } from "./strings";

const LANGS: Lang[] = ["uz", "ru", "en"];

function build(idx: number) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(S)) out[k] = v[idx];
  return out;
}

function initialLang(): Lang {
  try {
    const stored = localStorage.getItem("tracking.lang") as Lang | null;
    if (stored && LANGS.includes(stored)) return stored;
  } catch {
    /* storage unavailable */
  }
  return "uz";
}

i18n.use(initReactI18next).init({
  resources: Object.fromEntries(LANGS.map((l, i) => [l, { translation: build(i) }])),
  lng: initialLang(),
  fallbackLng: "uz",
  keySeparator: false,
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function setLanguage(lang: Lang) {
  i18n.changeLanguage(lang);
  document.documentElement.lang = lang;
  try {
    localStorage.setItem("tracking.lang", lang);
  } catch {
    /* ignore */
  }
}

export const LANG_LABELS: Record<Lang, string> = { uz: "O‘zbekcha", ru: "Русский", en: "English" };
export { LANGS };
export default i18n;
