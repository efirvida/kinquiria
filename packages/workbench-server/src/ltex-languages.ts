/**
 * The languages LTeX+ checks (its `ltex.language` setting takes a LanguageTool code), by the name a person reads. LanguageTool
 * keeps each language in a module jar of the release (`lib/language-<module>-<version>.jar`), so what a given installation
 * can check is what is found in its `lib/`: `languagesIn` reads that folder, and a language without its jar is not offered.
 *
 * The codes are the ones LTeX+ documents. The names follow the Settings mockup ("English (US)", "Spanish", "German", ...);
 * a variant of a language says its country.
 */
import { readdir } from "node:fs/promises";

export interface LtexLanguage {
  /** The LanguageTool code LTeX+ takes: `en-US`, `es`, `de-DE`. */
  readonly code: string;
  readonly name: string;
  /** The module jar of the release that holds the language. */
  readonly module: string;
}

const entry = (code: string, name: string, module = code.split("-")[0] ?? code): LtexLanguage => ({
  code,
  name,
  module,
});

export const LTEX_LANGUAGES: readonly LtexLanguage[] = [
  entry("en-US", "English (US)"),
  entry("en-GB", "English (UK)"),
  entry("en-AU", "English (Australia)"),
  entry("en-CA", "English (Canada)"),
  entry("en-NZ", "English (New Zealand)"),
  entry("en-ZA", "English (South Africa)"),
  entry("es", "Spanish"),
  entry("es-AR", "Spanish (Argentina)"),
  entry("fr", "French"),
  entry("de-DE", "German"),
  entry("de-AT", "German (Austria)"),
  entry("de-CH", "German (Switzerland)"),
  entry("pt-PT", "Portuguese"),
  entry("pt-BR", "Portuguese (Brazil)"),
  entry("pt-AO", "Portuguese (Angola)"),
  entry("pt-MZ", "Portuguese (Mozambique)"),
  entry("it", "Italian"),
  entry("nl", "Dutch"),
  entry("nl-BE", "Dutch (Belgium)"),
  entry("ca-ES", "Catalan"),
  entry("gl-ES", "Galician"),
  entry("pl-PL", "Polish"),
  entry("ru-RU", "Russian"),
  entry("uk-UA", "Ukrainian"),
  entry("be-BY", "Belarusian"),
  entry("sk-SK", "Slovak"),
  entry("sl-SI", "Slovenian"),
  entry("ro-RO", "Romanian"),
  entry("sv", "Swedish"),
  entry("da-DK", "Danish"),
  entry("el-GR", "Greek"),
  entry("ga-IE", "Irish"),
  entry("br-FR", "Breton"),
  entry("ast-ES", "Asturian"),
  entry("eo", "Esperanto"),
  entry("fa", "Persian"),
  entry("ar", "Arabic"),
  entry("ta-IN", "Tamil"),
  entry("tl-PH", "Tagalog"),
  entry("km-KH", "Khmer"),
  entry("ja-JP", "Japanese"),
  entry("zh-CN", "Chinese"),
];

export const LTEX_LANGUAGE_CODES: readonly string[] = LTEX_LANGUAGES.map((l) => l.code);
export const DEFAULT_LANGUAGE = "en-US";

export const isLtexLanguage = (code: unknown): code is string =>
  typeof code === "string" && LTEX_LANGUAGE_CODES.includes(code);

/** The languages whose module jar is in `lib` (the folder of an installed release), in the order above. */
export async function languagesIn(lib: string): Promise<LtexLanguage[]> {
  const names = await readdir(lib).catch(() => [] as string[]);
  const modules = new Set<string>();
  for (const name of names) {
    const match = /^language-(.+?)-\d[\d.]*\.jar$/.exec(name);
    if (match?.[1] !== undefined) modules.add(match[1]);
  }
  return LTEX_LANGUAGES.filter((language) => modules.has(language.module));
}
