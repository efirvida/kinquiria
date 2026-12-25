import { i18n } from "@lingui/core";

/** "library, notes and claims": the words of a list as the interface writes them, with no comma before "and". */
export function listOf(
  words: readonly string[],
  type: "conjunction" | "disjunction" = "conjunction",
): string {
  const locale = i18n.locale === "en" ? "en-GB" : i18n.locale || "en-GB";
  return new Intl.ListFormat(locale, { type }).format(words);
}
