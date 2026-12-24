/**
 * Where a comment or a suggestion is in a text that goes on changing (ADR-0034, amendment of 2026-12-24): the words, what is
 * around them, and where they started. The place is looked for in the text there is, by the server and by the editor with this
 * one function; when it cannot be told, there is none, and nothing is guessed. No I/O.
 */

/** The selectors of ADR-0006 for a passage of a text: the quote with its surroundings, and its position as a tie-breaker. */
export interface TextAnchor {
  readonly exact: string;
  readonly prefix: string;
  readonly suffix: string;
  /** Offset of the first character in the text it was made on. */
  readonly start: number;
}

export interface TextPlace {
  readonly from: number;
  readonly to: number;
  /** The words are the ones of the anchor (white space apart); otherwise they were edited. */
  readonly same: boolean;
}

const CONTEXT = 48;
const MOST_CONTEXT = 192;
/** Letters of the surroundings that have to agree for words found elsewhere to be the same place. */
const NEAR = 8;
/** Words this long are nobody else's: they are found without their surroundings. */
const DISTINCT = 24;
/** The least of a side that says where edited words begin or end. */
const EDGE = 12;

/** A text with each run of white space as one space, and where each of its characters is in the original. */
interface Squeezed {
  readonly text: string;
  readonly at: readonly number[];
}
function squeeze(text: string): Squeezed {
  let out = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const blank = /\s/.test(text[i] as string);
    if (blank && out.endsWith(" ")) continue;
    out += blank ? " " : text[i];
    at.push(i);
  }
  return { text: out, at };
}

function* occurrences(text: string, words: string): Generator<number> {
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) yield at;
}

/** How many characters `a` and `b` share at the end. */
function sharedEnd(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}
function sharedStart(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/** The anchor of `from`..`to`: as much of the surroundings as it takes to be the only such place, within a limit. */
export function anchorOf(text: string, from: number, to: number): TextAnchor {
  const exact = text.slice(from, to);
  for (let size = CONTEXT; ; size *= 2) {
    const prefix = text.slice(Math.max(0, from - size), from);
    const suffix = text.slice(to, to + size);
    const [, second] = occurrences(text, prefix + exact + suffix);
    if (second === undefined || size >= MOST_CONTEXT) return { exact, prefix, suffix, start: from };
  }
}

/** Finds anchors in one text; the text is read once however many are asked for. */
export function placesIn(text: string): (anchor: TextAnchor) => TextPlace | undefined {
  let held: Squeezed | undefined;
  return (anchor) => {
    held ??= squeeze(text);
    return place(text, held, anchor);
  };
}
export const findPlace = (text: string, anchor: TextAnchor): TextPlace | undefined =>
  placesIn(text)(anchor);

function place(text: string, held: Squeezed, anchor: TextAnchor): TextPlace | undefined {
  const words = squeeze(anchor.exact).text.trim();
  if (words === "") return undefined;
  const before = squeeze(anchor.prefix).text;
  const after = squeeze(anchor.suffix).text;
  const back = (from: number, to: number, same: boolean): TextPlace => ({
    from: held.at[from] as number,
    to: (held.at[to - 1] as number) + 1,
    same,
  });

  let best = -1;
  let found: number[] = [];
  for (const at of occurrences(held.text, words)) {
    const near =
      sharedEnd(
        before.trimEnd(),
        held.text.slice(Math.max(0, at - before.length - 1), at).trimEnd(),
      ) +
      sharedStart(
        after.trimStart(),
        held.text.slice(at + words.length, at + words.length + after.length + 1).trimStart(),
      );
    if (near > best) {
      best = near;
      found = [at];
    } else if (near === best) found.push(at);
  }
  const all = before.trimEnd().length + after.trimStart().length;
  if (
    found.length > 0 &&
    (best >= Math.min(NEAR, all) || (words.length >= DISTINCT && found.length === 1))
  ) {
    const [only, another] = found;
    if (another === undefined) return back(only as number, (only as number) + words.length, true);
    // Two places that nothing tells apart: the one that did not move, if one did not.
    const unmoved = found.find(
      (at) =>
        text.startsWith(anchor.exact, anchor.start) &&
        held.at[at] === anchor.start + leading(anchor.exact),
    );
    if (unmoved !== undefined) return back(unmoved, unmoved + words.length, true);
    return undefined;
  }
  return edited(held.text, words, before.trimEnd(), after.trimStart(), back);
}

const leading = (text: string): number => text.length - text.trimStart().length;

/** Other words between the same surroundings, when at least half of the words of the anchor are among them. */
function edited(
  text: string,
  words: string,
  before: string,
  after: string,
  back: (from: number, to: number, same: boolean) => TextPlace,
): TextPlace | undefined {
  const opening = before.slice(-EDGE * 2);
  const closing = after.slice(0, EDGE * 2);
  if (opening.length < EDGE && closing.length < EDGE) return undefined;
  const places: { from: number; to: number; share: number }[] = [];
  const most = words.length * 2 + 40;
  // From the words before to the words after; an anchor at an end of the text has only one of the two.
  const starts =
    opening.length < EDGE ? [0] : [...occurrences(text, opening)].map((at) => at + opening.length);
  for (const start of starts) {
    const end = closing.length < EDGE ? text.length : text.indexOf(closing, start);
    if (end < 0 || end - start > most) continue;
    const between = text.slice(start, end);
    const share = alike(words, between);
    if (share < 0.5) continue;
    const from = start + leading(between);
    places.push({ from, to: start + between.trimEnd().length, share });
  }
  const [only, another] = places.sort((a, b) => b.share - a.share);
  if (only === undefined || (another !== undefined && another.share === only.share))
    return undefined;
  return back(only.from, only.to, false);
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** The part of the words of `a` that `b` has, each counted once. */
function alike(a: string, b: string): number {
  const rest = wordsOf(b);
  const mine = wordsOf(a);
  if (mine.length === 0) return 0;
  let shared = 0;
  for (const word of mine) {
    const at = rest.indexOf(word);
    if (at < 0) continue;
    rest.splice(at, 1);
    shared++;
  }
  return shared / mine.length;
}
