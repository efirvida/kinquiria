/**
 * The pure rules of the reference editor's Keywords field (docs/design/mockups/keyword-suggest.js is the same code):
 * one text field of terms separated by commas or semicolons; the term being typed is matched against the library's
 * keywords and preferred terms; choosing one replaces that term, and a term that matches nothing stays as typed.
 */

/** One keyword or preferred term the field can suggest. */
export interface Suggestable {
  readonly form: string;
  readonly count?: number;
  /** A preferred term (a concept), drawn with the layers icon. */
  readonly term?: boolean;
  /** Other forms of a preferred term: the typed text matches them too. */
  readonly variants?: readonly string[];
}

/** How many suggestions the popover lists before it says how many more there are. */
export const SUGGESTION_CAP = 8;

const SEPARATOR = /[,;]/;

/** Lower case, no diacritics, dashes as spaces, one space between words (keyword-picker.js normalize). */
export const normalizeTerm = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[-–—]/g, " ")
    .replace(/\s+/g, " ");

/** The terms of a text, trimmed, empty ones dropped. */
export const termsOf = (text: string): string[] =>
  text
    .split(SEPARATOR)
    .map((term) => term.trim())
    .filter(Boolean);

/** The term the caret is in: the text between the separators around it. `start`/`end` bound the raw segment. */
export function currentTerm(
  text: string,
  caret: number,
): { start: number; end: number; term: string } {
  const at = Math.max(0, Math.min(caret, text.length));
  let start = 0;
  for (let index = at - 1; index >= 0; index--) {
    if (SEPARATOR.test(text.charAt(index))) {
      start = index + 1;
      break;
    }
  }
  let end = text.length;
  for (let index = at; index < text.length; index++) {
    if (SEPARATOR.test(text.charAt(index))) {
      end = index;
      break;
    }
  }
  return { start, end, term: text.slice(start, end).trim() };
}

/** How many typing mistakes a typed term of this length may hold: none up to 3 characters, then 1, then 2. */
const fuzzyLimit = (length: number): number => (length <= 3 ? 0 : length <= 7 ? 1 : 2);

/** The edit distance between two normalized strings (insert, delete, replace, swap of neighbours), or limit + 1 when over it. */
export function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    rows.push([]);
    for (let j = 0; j <= b.length; j++) {
      if (i === 0 || j === 0) {
        (rows[i] as number[])[j] = i + j;
        continue;
      }
      const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      let best = Math.min(
        ((rows[i - 1] as number[])[j] as number) + 1,
        ((rows[i] as number[])[j - 1] as number) + 1,
        ((rows[i - 1] as number[])[j - 1] as number) + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        a.charAt(i - 1) === b.charAt(j - 2) &&
        a.charAt(i - 2) === b.charAt(j - 1)
      ) {
        best = Math.min(best, ((rows[i - 2] as number[])[j - 2] as number) + 1);
      }
      (rows[i] as number[])[j] = best;
    }
  }
  return Math.min((rows[a.length] as number[])[b.length] as number, limit + 1);
}

/** The words of the typed text are each the start of some word of the form, in any order (two or more words only). */
const wordsOfQueryStartWords = (query: string, form: string): boolean => {
  const typed = query.split(" ");
  if (typed.length < 2) return false;
  const words = form.split(" ");
  return typed.every((word) => words.some((candidate) => candidate.startsWith(word)));
};

/**
 * The smallest distance between the typed text and the start of a text, one of its words, or the whole of it, with
 * the length typed give or take the mistakes allowed; undefined when no part is within the mistakes allowed for the length.
 */
function fuzzyDistance(query: string, texts: readonly string[]): number | undefined {
  const limit = fuzzyLimit(query.length);
  if (limit === 0) return undefined;
  let best = limit + 1;
  for (const text of texts) {
    for (const word of [text, ...text.split(" ")]) {
      for (
        let length = Math.max(1, query.length - limit);
        length <= query.length + limit;
        length++
      ) {
        best = Math.min(best, editDistance(query, word.slice(0, length), limit));
      }
    }
  }
  return best <= limit ? best : undefined;
}

/**
 * The items that match the typed term, best first: the form starts with it, holds it, a variant holds it, the typed
 * words start the form's words in any order, then a typo-tolerant match over the form and its variants. Within a
 * group the list's order stands (the fuzzy group goes by fewest mistakes). Items the field already holds are left out.
 */
export function suggestFor<T extends Pick<Suggestable, "form" | "count" | "variants">>(
  items: readonly T[],
  typed: string,
  options: { readonly held: readonly string[]; readonly cap?: number },
): { shown: T[]; more: number } {
  const query = normalizeTerm(typed);
  if (query === "") return { shown: [], more: 0 };
  const held = new Set(options.held.map(normalizeTerm));
  const ranked: { item: T; rank: number; distance: number; order: number }[] = [];
  items.forEach((item, order) => {
    const form = normalizeTerm(item.form);
    if (held.has(form)) return;
    const variants = (item.variants ?? []).map(normalizeTerm);
    let rank = -1;
    let distance = 0;
    if (form.startsWith(query)) rank = 0;
    else if (form.includes(query)) rank = 1;
    else if (variants.some((variant) => variant.includes(query))) rank = 2;
    else if (wordsOfQueryStartWords(query, form)) rank = 3;
    else {
      const near = fuzzyDistance(query, [form, ...variants]);
      if (near !== undefined) {
        rank = 4;
        distance = near;
      }
    }
    if (rank >= 0) ranked.push({ item, rank, distance, order });
  });
  const sorted = ranked
    .sort((a, b) => a.rank - b.rank || a.distance - b.distance || a.order - b.order)
    .map((entry) => entry.item);
  const cap = options.cap ?? SUGGESTION_CAP;
  return { shown: sorted.slice(0, cap), more: Math.max(0, sorted.length - cap) };
}

/** How well one normalized text matches the typed one: 0 starts with it, 1 holds it, 3 its words start the text's words, 4 within the mistakes allowed (fewer is closer). */
function scoreText(query: string, text: string): { rank: number; distance: number } | undefined {
  if (text.startsWith(query)) return { rank: 0, distance: 0 };
  if (text.includes(query)) return { rank: 1, distance: 0 };
  if (wordsOfQueryStartWords(query, text)) return { rank: 3, distance: 0 };
  const near = fuzzyDistance(query, [text]);
  return near === undefined ? undefined : { rank: 4, distance: near };
}

/** How many variants a suggestion lists beside its form. */
export const VARIANTS_SHOWN = 2;

/**
 * The variants of a suggestion that match the typed text, the closest first (the list's order breaks ties), so the
 * row can say why the term was offered. The form itself is never listed, nor a variant spelled like it.
 */
export function matchedVariants(item: Suggestable, typed: string): string[] {
  const query = normalizeTerm(typed);
  if (query === "") return [];
  const form = normalizeTerm(item.form);
  const seen = new Set<string>([form]);
  const found: { printed: string; rank: number; distance: number; order: number }[] = [];
  (item.variants ?? []).forEach((printed, order) => {
    const text = normalizeTerm(printed);
    if (seen.has(text)) return;
    seen.add(text);
    const score = scoreText(query, text);
    if (score !== undefined) found.push({ printed, ...score, order });
  });
  return found
    .sort((a, b) => a.rank - b.rank || a.distance - b.distance || a.order - b.order)
    .slice(0, VARIANTS_SHOWN)
    .map((entry) => entry.printed);
}

/**
 * The text after choosing `form` for the term at the caret, and the caret after it. A form the field already holds
 * (in another term) is not added twice: the typed term is dropped instead.
 */
export function insertSuggestion(
  text: string,
  caret: number,
  form: string,
): { text: string; caret: number } {
  const { start, end } = currentTerm(text, caret);
  const before = text.slice(0, start).replace(/\s+$/, "");
  const after = text.slice(end);
  const others = termsOf(text.slice(0, start) + after);
  const duplicate = others.some((term) => normalizeTerm(term) === normalizeTerm(form));
  const lead = before === "" ? "" : " ";
  if (duplicate) {
    const rest = after.replace(/^\s*[,;]\s*/, "");
    const next = `${before}${lead}${rest}`;
    return { text: next, caret: before.length + lead.length };
  }
  const tail = after.trim() === "" ? ", " : after;
  const next = `${before}${lead}${form}${tail}`;
  return {
    text: next,
    caret: before.length + lead.length + form.length + (after.trim() === "" ? 2 : 0),
  };
}

/** The text with each term once (compared by normal form), terms as typed, joined by ", ". */
export function dedupeTerms(text: string): string {
  const seen = new Set<string>();
  return termsOf(text)
    .filter((term) => {
      const key = normalizeTerm(term);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(", ");
}
