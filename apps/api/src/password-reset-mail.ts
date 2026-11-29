import { type Language, languages, resetLinkLifetimeMinutes } from "@print-planner/contracts";
import de from "./locales/de.json" with { type: "json" };
import en from "./locales/en.json" with { type: "json" };
import type { MailMessage } from "./mail.ts";

const messages: Record<Language, typeof en> = { en, de };

// Before a user picks a language the app follows the browser, so the email does too.
export function mailLanguage(saved: Language | null, acceptLanguage: string | null): Language {
  if (saved) {
    return saved;
  }
  const preferred = acceptLanguage?.split(",")[0]?.trim().split("-")[0];
  return languages.find((language) => language === preferred) ?? "en";
}

export function passwordResetMail(to: string, link: URL, language: Language): MailMessage {
  const { subject, text } = messages[language].passwordReset;
  return {
    to,
    subject,
    text: text
      .replace("{{minutes}}", String(resetLinkLifetimeMinutes))
      .replace("{{url}}", link.href),
  };
}
