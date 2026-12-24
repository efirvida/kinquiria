import { normalizeKeyword } from "./keywords.js";

/** English function words, normalized by the same rules as candidate tokens. */
const STOPWORDS = new Set(
  normalizeKeyword(
    "a about above after again against all am an and any are as at be because been before " +
      "being below between both but by can could did do does doing down during each few for " +
      "from further had has have having he her here hers herself him himself his how i if in " +
      "into is it its itself just me more most my myself no nor not now of off on once only or " +
      "other ought our ours ourselves out over own same she should so some such than that the " +
      "their theirs them themselves then there these they this those through to too under until " +
      "up us very was we were what when where which while who whom why will with would you " +
      "your yours yourself yourselves s t don aren couldn didn doesn hadn hasn haven isn mustn " +
      "needn shan shouldn wasn weren won wouldn",
  ).split(" "),
);

export interface KeywordCandidateDocument {
  readonly id: string;
  readonly title?: string;
  readonly abstract?: string;
  readonly keywords?: readonly string[];
}

export interface KeywordCandidateOptions {
  /** Maximum proposals to return; defaults to 30 and is capped at 200. */
  readonly maxCandidates?: number;
  /** Minimum number of documents containing the phrase; defaults to 1. */
  readonly minDocuments?: number;
}

export interface KeywordCandidate {
  readonly phrase: string;
  readonly score: number;
  readonly documents: string[];
  readonly declared: boolean;
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Whether a token in its normal form is an English function word. */
export const isStopword = (token: string) => STOPWORDS.has(token);
const rejectedEdge = (token: string) => STOPWORDS.has(token) || /^\p{N}+$/u.test(token);

/**
 * Propose keyword candidates for a person to assess, never labels or concepts.
 * Pure corpus TF-IDF over normalized unigrams, bigrams and trigrams; no writes,
 * query generation, or automatic approval. Declared keywords remain distinguishable.
 */
export function extractKeywordCandidates(
  documents: readonly KeywordCandidateDocument[],
  options: KeywordCandidateOptions = {},
): KeywordCandidate[] {
  const maxCandidates = Math.max(0, Math.min(200, Math.floor(options.maxCandidates ?? 30)));
  const minDocuments = options.minDocuments ?? 1;
  const declared = new Set<string>();
  const frequencies = new Map<string, { occurrences: number; documents: Set<string> }>();

  for (const document of documents) {
    for (const keyword of document.keywords ?? []) declared.add(normalizeKeyword(keyword));
    // Split before normalization removes the sentence punctuation.
    const segments = [
      ...(document.title ?? "").split(/[.!?;](?=\s|$)/u),
      ...(document.abstract ?? "").split(/[.!?;](?=\s|$)/u),
      ...(document.keywords ?? []),
    ];
    for (const segment of segments) {
      const form = normalizeKeyword(segment);
      const tokens = form === "" ? [] : form.split(" ");
      for (let start = 0; start < tokens.length; start++) {
        if (rejectedEdge(tokens[start] ?? "")) continue;
        for (let length = 1; length <= 3 && start + length <= tokens.length; length++) {
          if (rejectedEdge(tokens[start + length - 1] ?? "")) continue;
          const phrase = tokens.slice(start, start + length).join(" ");
          let frequency = frequencies.get(phrase);
          if (frequency === undefined) {
            frequency = { occurrences: 0, documents: new Set<string>() };
            frequencies.set(phrase, frequency);
          }
          frequency.occurrences++;
          frequency.documents.add(document.id);
        }
      }
    }
  }

  const ranked: KeywordCandidate[] = [];
  for (const [phrase, frequency] of frequencies) {
    if (frequency.documents.size < minDocuments) continue;
    const length = phrase.split(" ").length;
    const bonus = length === 3 ? 1.5 : length === 2 ? 1.25 : 1;
    const idf = Math.log((1 + documents.length) / (1 + frequency.documents.size)) + 1;
    ranked.push({
      phrase,
      score: frequency.occurrences * idf * bonus,
      documents: [...frequency.documents].sort(byText),
      declared: declared.has(phrase),
    });
  }
  ranked.sort((a, b) => b.score - a.score || byText(a.phrase, b.phrase));

  // All higher-ranked phrases participate, even those beyond the output limit.
  const covering = new Map<string, number>();
  const candidates: KeywordCandidate[] = [];
  for (const candidate of ranked) {
    const tokens = candidate.phrase.split(" ");
    if (tokens.length === 1) {
      if ((covering.get(candidate.phrase) ?? 0) >= candidate.documents.length) continue;
    } else {
      for (const token of tokens) {
        covering.set(token, Math.max(covering.get(token) ?? 0, candidate.documents.length));
      }
    }
    candidates.push(candidate);
  }
  return candidates.slice(0, maxCandidates);
}
