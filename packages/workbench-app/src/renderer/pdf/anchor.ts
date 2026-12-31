/**
 * The pure part of anchoring (ADR-0056): a page's text built from the items pdf.js extracts, a
 * selection turned into offsets of that text, the rectangles of a selection turned into page points,
 * and search. No DOM and no pdf.js here, so it is tested with plain data.
 */
import { lineBreak } from "@kinquiria/formats";
import type { Rect } from "@kinquiria/library/annotations";

export interface TextItem {
  readonly str: string;
  readonly hasEOL?: boolean;
}

/** `text` has each item's string, and a space where a line ends, unless one is there or the line ends in a hyphen that goes on. */
export interface PageText {
  readonly text: string;
  /** The same text with the signs that earlier readings gave, when they were others: a quote taken before has them so. */
  readonly before?: readonly string[];
  /** Where each item starts in `text`. */
  readonly starts: readonly number[];
}

/**
 * The same text for a page whether it is on screen or only read (re-anchoring and search use this). `earlier` are the items
 * as each reading before gave their signs, when they were others: each is as long as its own, so a place is the same in all.
 */
export function buildPageText(
  items: readonly TextItem[],
  ...earlier: readonly (readonly TextItem[])[]
): PageText {
  let text = "";
  const starts: number[] = [];
  let ended = false;
  for (const { str, hasEOL } of items) {
    if (ended && str !== "") {
      if (!/\s$/.test(text)) text += lineBreak(text, str);
      ended = false;
    }
    starts.push(text.length);
    text += str;
    ended ||= hasEOL === true;
  }
  if (earlier.length === 0) return { text, starts };
  const before = earlier.map((reading) =>
    reading.reduce((said, { str }, i) => said + text.slice(said.length, starts[i]) + str, ""),
  );
  return { text, starts, before };
}

/** The same items as the lines of the page: a wider space between two of them is an empty line. */
export function linesOf(
  items: readonly (TextItem & { readonly transform: readonly number[]; readonly height: number })[],
): string {
  let text = "";
  let above: { readonly y: number; readonly height: number } | undefined;
  for (const { str, transform, height } of items) {
    if (str.trim() === "") {
      if (str !== "" && text !== "" && !/\s$/.test(text)) text += " ";
      continue;
    }
    const y = transform[5] ?? 0;
    const down = above === undefined ? 0 : above.y - y;
    const tall = Math.max(height, above?.height ?? 0);
    // An exponent stands a little higher on the same line; a column to the right begins again at the top.
    if (above !== undefined && Math.abs(down) > tall * 0.6) {
      text = text.trimEnd();
      text += down > tall * 1.9 || down < 0 ? "\n\n" : lineBreak(text, str) === "" ? "" : "\n";
    }
    text += str;
    above = { y, height };
  }
  return text;
}

export interface TextPoint {
  readonly item: number;
  /** A character offset inside that item's string. */
  readonly offset: number;
}

/** The index in the page text of a point in an item. */
export function indexOfPoint(page: PageText, point: TextPoint): number {
  const start = page.starts[point.item];
  return start === undefined ? 0 : start + point.offset;
}

/** The item a text index falls in. */
export function itemAt(page: PageText, index: number): number {
  let found = 0;
  for (let i = 0; i < page.starts.length; i++) {
    if ((page.starts[i] ?? 0) <= index) found = i;
    else break;
  }
  return found;
}

/** A selection's two ends as a range of the page text: ordered, clamped and trimmed of blanks. */
export function selectionRange(
  page: PageText,
  a: TextPoint,
  b: TextPoint,
): { start: number; end: number } | undefined {
  let start = indexOfPoint(page, a);
  let end = indexOfPoint(page, b);
  if (start > end) [start, end] = [end, start];
  start = Math.max(0, start);
  end = Math.min(page.text.length, end);
  while (start < end && /\s/.test(page.text[start] ?? "")) start += 1;
  while (end > start && /\s/.test(page.text[end - 1] ?? "")) end -= 1;
  return end > start ? { start, end } : undefined;
}

/** Case folding that never changes the length of the text, so offsets stay valid. */
const fold = (text: string): string =>
  Array.from(text, (char) => {
    const lower = char.toLowerCase();
    return lower.length === char.length ? lower : char;
  }).join("");

export interface Match {
  readonly start: number;
  readonly end: number;
}

/** A minus is looked for with the hyphen of the keyboard. */
const plain = (text: string): string => fold(text).replace(/\u2212/g, "-");

/**
 * Every place `query` occurs in a page's text, ignoring case; runs of blanks in the query match any blanks, and a word is found
 * also where the end of a line breaks it with a hyphen.
 */
export function findMatches(text: string, query: string): Match[] {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const haystack = plain(text);
  const pattern = terms
    .map((term) =>
      plain(term)
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/(?<=\p{L})(?=\p{L})/gu, "[-\u2010]?"),
    )
    .join("\\s+");
  const found: Match[] = [];
  for (const match of haystack.matchAll(new RegExp(pattern, "g"))) {
    found.push({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length });
  }
  return found;
}

/** Letters and digits only, lower case, each with where it sits in the text: blanks, line breaks and hyphens drop out. */
function skeleton(text: string): { chars: string; at: number[] } {
  let chars = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    if (/[\p{L}\p{N}]/u.test(char)) {
      chars += char.toLowerCase();
      at.push(i);
    }
  }
  return { chars, at };
}

const PASSAGE_FALLBACK_LETTERS = 40;

/**
 * Where a cited passage's `quote` sits in a page's text, or undefined. Compares letters and digits only, so line breaks,
 * hyphenation and different spacing between the two extractions do not matter. Tries the whole quote, then its first letters.
 */
export function findPassage(
  { text, before = [] }: Omit<PageText, "starts">,
  quote: string,
): Match | undefined {
  for (const reading of [text, ...before]) {
    const found = findIn(reading, quote);
    if (found !== undefined) return found;
  }
  return undefined;
}

function findIn(text: string, quote: string): Match | undefined {
  const want = skeleton(quote).chars;
  if (want === "") return undefined;
  const page = skeleton(text);
  for (const needle of [want, want.slice(0, PASSAGE_FALLBACK_LETTERS)]) {
    if (needle.length < 8) continue;
    const index = page.chars.indexOf(needle);
    if (index >= 0) {
      const start = page.at[index] ?? 0;
      return { start, end: (page.at[index + needle.length - 1] ?? start) + 1 };
    }
  }
  return undefined;
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The client rectangles of a selection as page points at scale 1, origin at the top left of the page,
 * one rectangle per line: pieces that sit on one line and touch are merged, and one inside another is dropped.
 */
export function pageRects(
  boxes: readonly Box[],
  page: { left: number; top: number },
  scale: number,
): Rect[] {
  return wholeLines(
    boxes
      .filter((box) => box.width > 0.5 && box.height > 0.5)
      .map(
        (box) =>
          [
            (box.left - page.left) / scale,
            (box.top - page.top) / scale,
            box.width / scale,
            box.height / scale,
          ] as const,
      )
      .sort((a, b) => a[1] - b[1] || a[0] - b[0]),
  );
}

/** How far apart two pieces of one line may be, in points. */
const TOUCH = 2;
/** What is this much lower than its neighbour is a raised or a lowered figure of it, when it is also narrower. */
const SMALL = 0.8;

/** Two pieces of one line as one, or undefined when they are not of one line. */
function joined(a: Rect, b: Rect): Rect | undefined {
  const [ax, ay, aw, ah] = a;
  const [bx, by, bw, bh] = b;
  if (Math.max(ax, bx) - Math.min(ax + aw, bx + bw) > TOUCH) return undefined;
  const x = Math.min(ax, bx);
  const w = Math.max(ax + aw, bx + bw) - x;
  const least = Math.min(ah, bh);
  const alike = least >= SMALL * Math.max(ah, bh);
  if (alike && Math.abs(ay + ah / 2 - (by + bh / 2)) < least / 2) {
    const y = Math.min(ay, by);
    return [x, y, w, Math.max(ay + ah, by + bh) - y];
  }
  const [line, figure] = ah > bh ? [a, b] : [b, a];
  const shared = Math.min(ay + ah, by + bh) - Math.max(ay, by);
  const raised = !alike && figure[2] < line[2] && shared > least / 4;
  // The band of the line is kept: one that grew with each exponent would run over the line above.
  return raised ? [x, line[1], w, line[3]] : undefined;
}

/**
 * The rectangles of a passage, one for each line. An exponent is drawn above its line, so it comes as a piece apart that
 * cuts the line in two; here they are one again, in marks that were kept in pieces too.
 */
export function wholeLines(rects: readonly Rect[]): Rect[] {
  const lines: Rect[] = [];
  const left = [...rects];
  while (left.length > 0) {
    let line = left.shift() as Rect;
    for (let at = 0; at < left.length; at++) {
      const both = joined(line, left[at] as Rect);
      if (both === undefined) continue;
      line = both;
      left.splice(at, 1);
      // What did not touch it before can touch it now.
      at = -1;
    }
    lines.push(line);
  }
  return lines;
}

/** The first words of a text, for a name that does not need the whole note. */
export function excerpt(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** Page and section label of a note row, as the mockup writes it ("p. 3"); the section is not known without an outline. */
export const pageLabel = (page: number): string => `p. ${page}`;

/**
 * The short name a tab, the outline and the status bar give a PDF (reader.html: "Okonkwo 2019"): the first
 * author's family name and the year; without them the PDF's title, else its file name without `.pdf`.
 */
export function shortName(
  meta: { authors: readonly string[]; year?: number | undefined } | undefined,
  fallback: { title?: string | undefined; name?: string | undefined },
): string {
  const first = meta?.authors[0]?.trim();
  if (first !== undefined && first !== "" && meta?.year !== undefined) {
    const family = first.includes(",") ? first.split(",")[0] : first.split(/\s+/).at(-1);
    if (family !== undefined && family.trim() !== "") return `${family.trim()} ${meta.year}`;
  }
  const title = fallback.title?.trim();
  if (title !== undefined && title !== "") return title;
  return (fallback.name ?? "PDF").replace(/\.pdf$/i, "");
}
