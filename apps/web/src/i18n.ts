import { type Language, languages } from "@print-planner/contracts";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import de from "./locales/de.json";
import en from "./locales/en.json";

function browserLanguage(): Language {
  const preferred = navigator.language.split("-")[0];
  return languages.find((language) => language === preferred) ?? "en";
}

export async function initI18n(): Promise<void> {
  i18next.on("languageChanged", (language) => {
    document.documentElement.lang = language;
  });
  await i18next.use(initReactI18next).init({
    resources: {
      en: { translation: en },
      de: { translation: de },
    },
    lng: browserLanguage(),
    fallbackLng: "en",
    supportedLngs: languages,
    interpolation: { escapeValue: false },
  });
}

// A user who never picked a language gets the browser's, as before signing in.
export async function applyLanguage(language: Language | null): Promise<void> {
  const wanted = language ?? browserLanguage();
  if (i18next.language !== wanted) {
    await i18next.changeLanguage(wanted);
  }
}
