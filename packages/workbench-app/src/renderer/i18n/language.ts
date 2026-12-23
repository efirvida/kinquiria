import { i18n } from "@lingui/core";

/** The languages a person can choose (ADR-0076 decision 2); `system` follows the computer. */
export const LANGUAGES = ["system", "en", "es"] as const;
export type Language = (typeof LANGUAGES)[number];
/** The languages with a catalog. `pseudo` is the made-up one the tests use to find text that is cut or not translated. */
export type Locale = "en" | "es" | "pseudo";

export const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.includes(value as Language);

/** The computer's language when we have it, else English. */
export function systemLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    if (base === "en" || base === "es") return base;
  }
  return "en";
}

export const localeOf = (language: Language, preferred: readonly string[]): Locale =>
  language === "system" ? systemLocale(preferred) : language;

// English is the key of every sentence, so it is right before any catalog arrives, and in the unit tests, which load none.
i18n.loadAndActivate({ locale: "en", messages: {} });

export { i18n };
