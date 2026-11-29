import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import de from "./locales/de.json";
import en from "./locales/en.json";

export const supportedLanguages = ["en", "de"] as const;

function browserLanguage(): string {
  const preferred = navigator.language.split("-")[0];
  return supportedLanguages.find((language) => language === preferred) ?? "en";
}

export async function initI18n(): Promise<void> {
  await i18next.use(initReactI18next).init({
    resources: {
      en: { translation: en },
      de: { translation: de },
    },
    lng: browserLanguage(),
    fallbackLng: "en",
    supportedLngs: supportedLanguages,
    interpolation: { escapeValue: false },
  });
}
