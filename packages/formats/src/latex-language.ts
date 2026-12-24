/** The language a manuscript says it is in, by the options of babel or polyglossia (ADR-0022, amendment of 2026-12-24). */
import { maskHidden } from "./latex-macros.js";

/** The names babel and polyglossia give to a language, by its code. A region is kept: Mexico writes 1.5 and Spain 1,5. */
const NAMES: Readonly<Record<string, readonly string[]>> = {
  ca: ["catalan"],
  cs: ["czech"],
  da: ["danish"],
  de: ["german", "ngerman", "germanb"],
  "de-AT": ["austrian", "naustrian"],
  "de-CH": ["swissgerman", "nswissgerman"],
  el: ["greek"],
  en: ["english"],
  "en-AU": ["australian"],
  "en-CA": ["canadian"],
  "en-GB": ["british", "ukenglish"],
  "en-US": ["american", "usenglish"],
  es: ["spanish"],
  "es-MX": ["mexican", "spanishmx"],
  fi: ["finnish"],
  fr: ["french", "francais", "acadian"],
  "fr-CA": ["canadien"],
  gl: ["galician"],
  hu: ["hungarian", "magyar"],
  it: ["italian"],
  nl: ["dutch"],
  no: ["norsk", "nynorsk", "norwegian"],
  pl: ["polish"],
  pt: ["portuguese", "portuges"],
  "pt-BR": ["brazilian", "brazil"],
  ro: ["romanian"],
  ru: ["russian"],
  sv: ["swedish"],
  tr: ["turkish"],
  uk: ["ukrainian"],
};
const CODES = new Map(
  Object.entries(NAMES).flatMap(([code, names]) => names.map((name) => [name, code] as const)),
);

/** The code of a language written as a name in English ("Spanish") or as a code ("es", "es-MX"); undefined for any other word. */
export function languageCode(written: string): string | undefined {
  const word = written.trim().toLowerCase();
  if (CODES.has(word)) return CODES.get(word);
  const [base = "", region] = word.split("-");
  if (region !== undefined && !/^[a-z]{2}$/.test(region)) return undefined;
  const known = Object.keys(NAMES).some((code) => code === base);
  return known ? (region === undefined ? base : `${base}-${region.toUpperCase()}`) : undefined;
}

/** The main language of a manuscript, as its preamble says it; undefined when it does not, or names one that is not known. */
export function declaredLanguage(tex: string): string | undefined {
  const visible = maskHidden(tex);
  const poly = /\\set(?:main|default)language\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/.exec(visible)?.[1];
  if (poly !== undefined) return languageCode(poly);
  const babel = /\\usepackage\s*(?:\[([^\]]*)\])?\s*\{(?:[^{}]*,)?\s*babel\s*(?:,[^{}]*)?\}/.exec(
    visible,
  );
  if (babel === null) return undefined;
  const main = /(?:^|,)\s*main\s*=\s*\{?\s*([\w-]+)/.exec(babel[1] ?? "")?.[1];
  if (main !== undefined) return languageCode(main);
  // The last one is the main one; babel also reads the options of the class.
  const last = (options = "") =>
    options
      .split(",")
      .flatMap((option) => languageCode(option.trim().split(".")[0] ?? "") ?? [])
      .at(-1);
  return last(babel[1]) ?? last(/\\documentclass\s*\[([^\]]*)\]/.exec(visible)?.[1]);
}
