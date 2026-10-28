/**
 * The language of a text, detected locally (no model, no network, no tokens) so the retrieval index can say
 * what it holds and the calling agent can ask in the languages of the documents (ADR-0018 decision 10).
 * Codes are ISO 639-1 where one exists and ISO 639-3 otherwise; `und` is "could not tell" (too short or mixed).
 */
import { francAll } from "franc-min";

export const UNDETERMINED = "und";

/** ISO 639-3 (what franc-min returns) to ISO 639-1, for the languages research is usually written in. */
const TWO_LETTER: Readonly<Record<string, string>> = {
  eng: "en",
  spa: "es",
  por: "pt",
  fra: "fr",
  deu: "de",
  ita: "it",
  nld: "nl",
  rus: "ru",
  ukr: "uk",
  pol: "pl",
  ces: "cs",
  swe: "sv",
  dan: "da",
  nob: "no",
  fin: "fi",
  tur: "tr",
  ell: "el",
  hun: "hu",
  ron: "ro",
  cat: "ca",
  cmn: "zh",
  jpn: "ja",
  kor: "ko",
  arb: "ar",
  pes: "fa",
  heb: "he",
  hin: "hi",
  ind: "id",
  vie: "vi",
  tha: "th",
};

/** Texts shorter than this carry too few trigrams to be told apart reliably. */
const MIN_CHARS = 40;
/** The part of a long text that is read: its middle, away from front matter and reference lists. */
const SAMPLE_CHARS = 4000;

export function detectLanguage(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length < MIN_CHARS) return UNDETERMINED;
  const start = flat.length > SAMPLE_CHARS ? Math.floor((flat.length - SAMPLE_CHARS) / 2) : 0;
  const best = francAll(flat.slice(start, start + SAMPLE_CHARS), { minLength: MIN_CHARS })[0];
  if (best === undefined || best[0] === "und") return UNDETERMINED;
  return TWO_LETTER[best[0]] ?? best[0];
}
