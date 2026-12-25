/**
 * The manner of a text, counted (ADR-0080 decision 3), and the runs of words a draft repeats from a source (decision 6).
 *
 * Nothing here reads meaning. Lengths are counted in any language; the lists of words (first person, passive,
 * caution, emphasis) are English only, and for another language those counts are absent and never zero.
 */

import { maskHidden, proseOf } from "@kinquiria/formats";

/** A word of a text with where it is: letters, digits and the signs inside a word. */
interface Token {
  readonly word: string;
  readonly from: number;
  readonly to: number;
}
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
function tokens(text: string): Token[] {
  const found: Token[] = [];
  for (const match of text.matchAll(WORD))
    found.push({
      word: match[0].toLowerCase().replaceAll("’", "'"),
      from: match.index,
      to: match.index + match[0].length,
    });
  return found;
}

/** Abbreviations after which a full stop does not end a sentence. */
const SHORT =
  /(?:\b(?:e\.g|i\.e|et al|fig|figs|eq|eqs|ref|refs|vs|cf|ca|approx|no|vol|sec|dr|prof|resp)|(?<!\d\s)\b\p{Lu})$/iu;
/** The sentences of a paragraph. A stop after an abbreviation, an initial or inside a number does not end one. */
export function sentencesOf(paragraph: string): string[] {
  const found: string[] = [];
  let start = 0;
  for (const match of paragraph.matchAll(/[.!?]+["”')\]]*(?=\s+[\p{Lu}\p{N}"“([]|\s*$)/gu)) {
    const end = match.index + match[0].length;
    const before = paragraph.slice(start, match.index);
    if (match[0].startsWith(".") && SHORT.test(before)) continue;
    const sentence = paragraph.slice(start, end).trim();
    if (sentence !== "") found.push(sentence);
    start = end;
  }
  const rest = paragraph.slice(start).trim();
  if (rest !== "") found.push(rest);
  return found;
}

const middle = (values: readonly number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[half] as number)
    : ((sorted[half - 1] as number) + (sorted[half] as number)) / 2;
};
const part = (count: number, of: number): number => (of === 0 ? 0 : count / of);

const FIRST_PERSON = new Set(["we", "our", "us", "ours", "i", "my"]);
const BE = new Set(["is", "are", "was", "were", "be", "been", "being"]);
/** Participles that do not end in -ed, the common ones of scientific prose. */
const PARTICIPLES = new Set(
  "shown found given taken made done seen known chosen drawn held kept left written built set put run grown fed led read sent spent taught thought understood begun broken driven fallen frozen hidden risen spoken stolen sworn torn worn woven withdrawn undertaken overcome cut hit shut split spread".split(
    " ",
  ),
);
const NOT_PARTICIPLE = new Set([
  "need",
  "speed",
  "seed",
  "feed",
  "indeed",
  "exceed",
  "proceed",
  "embed",
]);
const PAST = new Set(["was", "were", "had", "did"]);
const PRESENT = new Set(["is", "are", "has", "have", "do", "does"]);
const CAUTION = new Set(
  "may might could suggest suggests suggested appear appears appeared seem seems seemed likely unlikely possibly possible perhaps probably presumably apparently approximately roughly indicate indicates indicated tend tends tended".split(
    " ",
  ),
);
const EMPHASIS = new Set(
  "clearly demonstrate demonstrates demonstrated prove proves proved proven strongly undoubtedly certainly definitely obviously remarkably always never unequivocally conclusively establish establishes established".split(
    " ",
  ),
);
/** "Smith et al. (2020)", "Smith and Jones (2020)", "Smith [12]": the author is part of the sentence. */
const IN_SENTENCE =
  /\b\p{Lu}[\p{L}'’-]+(?:\s+(?:et al\.?|and\s+\p{Lu}[\p{L}'’-]+|&\s+\p{Lu}[\p{L}'’-]+))?\s*(?:\(\s*\d{4}[a-z]?\s*\)|\[\s*\d+(?:\s*[,–-]\s*\d+)*\s*\])/gu;
/** "(Smith, 2020)", "(Smith et al., 2020; Jones, 2019)", "[12]", "[3–5]": the citation stands outside it. */
const IN_BRACKETS =
  /\((?:[^()]*?\b\d{4}[a-z]?)(?:\s*[;,][^()]*?\b\d{4}[a-z]?)*\s*\)|\[\s*\d+(?:\s*[,–-]\s*\d+)*\s*\]/gu;

export interface VoiceCounts {
  readonly sentences: number;
  readonly words: number;
  /** Words in a sentence: the middle one, and the ones a quarter from each end. */
  readonly sentenceWords: { readonly middle: number; readonly low: number; readonly high: number };
  /** Words in a paragraph, the middle one. */
  readonly paragraphWords: number;
  /** Citations where the author is part of the sentence, of all the citations found; absent with none. */
  readonly citationsInSentence?: number;
  readonly citations: number;
  /** The parts below are of the sentences, from 0 to 1; absent when the language is not English. */
  readonly firstPerson?: number;
  readonly passive?: number;
  /** Of the sentences whose tense could be told: the part in the past. */
  readonly past?: number;
  /** For each thousand words. */
  readonly caution?: number;
  readonly emphasis?: number;
}

/** Counts the manner of a prose text: paragraphs are apart by an empty line. `english` says whether the word lists apply. */
export function measureVoice(text: string, english = true): VoiceCounts {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((one) => one.replace(/\s+/g, " ").trim())
    .filter((one) => one !== "");
  const lengths: number[] = [];
  const paragraphLengths: number[] = [];
  let first = 0;
  let passive = 0;
  let past = 0;
  let told = 0;
  let caution = 0;
  let emphasis = 0;
  let words = 0;
  let inSentence = 0;
  let citations = 0;
  for (const paragraph of paragraphs) {
    let inParagraph = 0;
    inSentence += [...paragraph.matchAll(IN_SENTENCE)].length;
    citations += [...paragraph.matchAll(IN_BRACKETS)].length;
    for (const sentence of sentencesOf(paragraph)) {
      const list = tokens(sentence).map(({ word }) => word);
      if (list.length === 0) continue;
      lengths.push(list.length);
      inParagraph += list.length;
      if (!english) continue;
      if (list.some((word) => FIRST_PERSON.has(word))) first++;
      // A form of "to be" and, within three words, a participle: "was measured", "were then carefully tested".
      const isPassive = list.some(
        (word, at) =>
          BE.has(word) &&
          list
            .slice(at + 1, at + 4)
            .some(
              (next) =>
                PARTICIPLES.has(next) ||
                (next.length > 4 && next.endsWith("ed") && !NOT_PARTICIPLE.has(next)),
            ),
      );
      if (isPassive) passive++;
      const verb = list.find((word) => PAST.has(word) || PRESENT.has(word));
      if (verb !== undefined) {
        told++;
        if (PAST.has(verb)) past++;
      }
      for (const word of list) {
        if (CAUTION.has(word)) caution++;
        if (EMPHASIS.has(word)) emphasis++;
      }
    }
    words += inParagraph;
    if (inParagraph > 0) paragraphLengths.push(inParagraph);
  }
  const sorted = [...lengths].sort((a, b) => a - b);
  const quarter = (at: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))] ?? 0;
  const sentences = lengths.length;
  return {
    sentences,
    words,
    sentenceWords: { middle: middle(lengths), low: quarter(0.25), high: quarter(0.75) },
    paragraphWords: middle(paragraphLengths),
    citations,
    ...(citations === 0
      ? {}
      : { citationsInSentence: part(Math.min(inSentence, citations), citations) }),
    ...(english && sentences > 0
      ? {
          firstPerson: part(first, sentences),
          passive: part(passive, sentences),
          ...(told === 0 ? {} : { past: part(past, told) }),
          caution: part(caution * 1000, words),
          emphasis: part(emphasis * 1000, words),
        }
      : {}),
  };
}

/** The voice of several texts as one: each count is the middle one of the texts that have it, so a long text does not weigh more. */
export function joinVoices(all: readonly VoiceCounts[]): VoiceCounts | undefined {
  const used = all.filter((one) => one.sentences > 0);
  if (used.length === 0) return undefined;
  const of = (read: (one: VoiceCounts) => number | undefined): number | undefined => {
    const values = used.map(read).filter((value): value is number => value !== undefined);
    return values.length === 0 ? undefined : middle(values);
  };
  const maybe = <K extends string>(name: K, value: number | undefined) =>
    (value === undefined ? {} : { [name]: value }) as { [P in K]?: number };
  return {
    sentences: used.reduce((sum, one) => sum + one.sentences, 0),
    words: used.reduce((sum, one) => sum + one.words, 0),
    sentenceWords: {
      middle: of((one) => one.sentenceWords.middle) ?? 0,
      low: of((one) => one.sentenceWords.low) ?? 0,
      high: of((one) => one.sentenceWords.high) ?? 0,
    },
    paragraphWords: of((one) => one.paragraphWords) ?? 0,
    citations: used.reduce((sum, one) => sum + one.citations, 0),
    ...maybe(
      "citationsInSentence",
      of((one) => one.citationsInSentence),
    ),
    ...maybe(
      "firstPerson",
      of((one) => one.firstPerson),
    ),
    ...maybe(
      "passive",
      of((one) => one.passive),
    ),
    ...maybe(
      "past",
      of((one) => one.past),
    ),
    ...maybe(
      "caution",
      of((one) => one.caution),
    ),
    ...maybe(
      "emphasis",
      of((one) => one.emphasis),
    ),
  };
}

export interface CopiedRun {
  /** Where the run is in the draft. */
  readonly from: number;
  readonly to: number;
  readonly words: number;
  readonly sourceId: string;
  /** Where the same words are in that source. */
  readonly sourceFrom: number;
  readonly sourceTo: number;
}

/** Text between quotation marks, and LaTeX quotations: words there are quoted, not copied. */
const QUOTED =
  /“[^”]*”|"[^"\n]*"|``[\s\S]*?''|\\begin\{(quote|quotation)\}[\s\S]*?\\end\{\1\}|\\(?:enquote|textquote|kqquote)\{[^{}]*\}/g;

/**
 * The runs of `least` words or more that a draft has in common with a source, word for word (case, signs and line
 * breaks apart), outside its quotations. Each run is the longest one there, with the first source that has it.
 */
export function copiedRuns(
  draft: string,
  sources: readonly { readonly id: string; readonly text: string }[],
  least = 8,
): CopiedRun[] {
  return runsIn(draft, draft, sources, least);
}

/**
 * The same for a LaTeX text: the words compared are those a reader reads (commands, keys, formulas and comments are
 * not words), a quotation is one as it is written, and every place is a place of the text as it was given.
 */
export function copiedRunsInLatex(
  tex: string,
  sources: readonly { readonly id: string; readonly text: string }[],
  least = 8,
): CopiedRun[] {
  const visible = maskHidden(tex);
  return runsIn(proseOf(visible), visible, sources, least);
}

const keyAt = (list: readonly Token[], at: number, least: number): string => {
  let joined = "";
  for (let step = 0; step < least; step++) joined += `${(list[at + step] as Token).word} `;
  return joined;
};

/**
 * A draft made ready to be asked, text after text, whether one has a run of `least` words in common with it. It keeps
 * the draft's runs and nothing of the texts, so a whole library can be asked and only the texts that answer yes are
 * compared with `copiedRuns`.
 */
export function runFinder(draft: string, least = 8): (text: string) => boolean {
  const mine = tokens(draft);
  const runs = new Set<string>();
  for (let at = 0; at + least <= mine.length; at++) runs.add(keyAt(mine, at, least));
  return (text) => {
    if (runs.size === 0) return false;
    const list = tokens(text);
    for (let at = 0; at + least <= list.length; at++)
      if (runs.has(keyAt(list, at, least))) return true;
    return false;
  };
}

/** `words` and `written` are the same text in the same places: the words are read in one, the quotations in the other. */
function runsIn(
  words: string,
  written: string,
  sources: readonly { readonly id: string; readonly text: string }[],
  least: number,
): CopiedRun[] {
  const quoted = [...written.matchAll(QUOTED)].map(
    (match) => [match.index, match.index + match[0].length] as const,
  );
  const mine = tokens(words);
  const free = mine.map(({ from }) => !quoted.some(([a, b]) => from >= a && from < b));
  const key = (list: readonly Token[], at: number) => keyAt(list, at, least);
  const found: CopiedRun[] = [];
  /** Up to which word of the draft a run has already been reported. */
  let covered = 0;
  const indexes = sources.map((source) => {
    const list = tokens(source.text);
    const places = new Map<string, number[]>();
    for (let at = 0; at + least <= list.length; at++) {
      const name = key(list, at);
      const held = places.get(name);
      if (held === undefined) places.set(name, [at]);
      else if (held.length < 32) held.push(at);
    }
    return { id: source.id, list, places };
  });
  for (let at = 0; at + least <= mine.length; at++) {
    if (at < covered) continue;
    let best: { length: number; id: string; list: readonly Token[]; start: number } | undefined;
    const name = key(mine, at);
    for (const { id, list, places } of indexes) {
      for (const start of places.get(name) ?? []) {
        let length = least;
        while (
          at + length < mine.length &&
          start + length < list.length &&
          (mine[at + length] as Token).word === (list[start + length] as Token).word
        )
          length++;
        if (best === undefined || length > best.length) best = { length, id, list, start };
      }
    }
    if (best === undefined) continue;
    // Quoted words break a run: what is left outside must still be long enough.
    let from = at;
    for (let step = at; step <= at + best.length; step++) {
      const ends = step === at + best.length || free[step] !== true;
      if (!ends) continue;
      if (step - from >= least)
        found.push({
          from: (mine[from] as Token).from,
          to: (mine[step - 1] as Token).to,
          words: step - from,
          sourceId: best.id,
          sourceFrom: (best.list[best.start + from - at] as Token).from,
          sourceTo: (best.list[best.start + step - 1 - at] as Token).to,
        });
      from = step + 1;
    }
    covered = at + best.length;
  }
  return found;
}
