/**
 * Suggestions as changes of a text (ADR-0034, amendment of 2026-12-24): what a person's text changes of the file, word by word,
 * what a waiting suggestion changes and where, and the text with some of them in it. The server and the editor read them here.
 */
import { anchorOf, findPlace, type TextAnchor } from "./text-anchor.js";

/** `text` takes the place of `from`..`to`. */
export interface TextEdit {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/** What a suggestion says it changes: these words, between these, by those. */
export interface TextReplacement {
  readonly quote: string;
  readonly prefix: string;
  readonly suffix: string;
  readonly replacement: string;
}

/** Changes with no more unchanged words than this between them are one. */
const JOINED_WORDS = 2;
/** The most differences looked for one by one; a text that differs more is one change. */
const MOST_DIFFERENCES = 1500;

const pieces = (text: string): string[] =>
  text.match(/\n|[^\S\n]+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];

/** What `after` changes of `before`, in order, by whole words. */
export function changesBetween(before: string, after: string): TextEdit[] {
  if (before === after) return [];
  const a = pieces(before);
  const b = pieces(after);
  const at = (list: readonly string[], count: number) => {
    const sums = [0];
    for (let i = 0; i < count; i++) sums.push((sums[i] as number) + (list[i] as string).length);
    return sums;
  };
  const inA = at(a, a.length);
  const inB = at(b, b.length);
  const runs: { a0: number; a1: number; b0: number; b1: number }[] = [];
  for (const run of changedRuns(a, b)) {
    const last = runs.at(-1);
    const between = last === undefined ? undefined : a.slice(last.a1, run.a0);
    const near =
      between !== undefined &&
      !between.includes("\n") &&
      between.filter((piece) => /[\p{L}\p{N}]/u.test(piece)).length <= JOINED_WORDS;
    if (last !== undefined && near) Object.assign(last, { a1: run.a1, b1: run.b1 });
    else runs.push({ ...run });
  }
  return runs.map(({ a0, a1, b0, b1 }) => ({
    from: inA[a0] as number,
    to: inA[a1] as number,
    text: after.slice(inB[b0], inB[b1]),
  }));
}

/** `a0`..`a1` of the first list became `b0`..`b1` of the second. */
export interface ChangedRun {
  readonly a0: number;
  readonly a1: number;
  readonly b0: number;
  readonly b1: number;
}

/** What differs between two lists of words or of lines, in order; two that differ too much are one change. */
export function changedRuns(a: readonly string[], b: readonly string[]): ChangedRun[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const kept = matches(a.slice(start, a.length - end), b.slice(start, b.length - end));
  const runs: ChangedRun[] = [];
  let x = start;
  let y = start;
  for (const [i, j] of [
    ...kept.map(([i, j]) => [i + start, j + start] as const),
    [a.length - end, b.length - end] as const,
  ]) {
    if (i > x || j > y) runs.push({ a0: x, a1: i, b0: y, b1: j });
    x = i + 1;
    y = j + 1;
  }
  return runs;
}

/** The longest common subsequence of two lists as pairs of positions (Myers), or nothing when they differ too much. */
function matches(a: readonly string[], b: readonly string[]): [number, number][] {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return [];
  const most = Math.min(n + m, MOST_DIFFERENCES);
  const reach = new Map<number, number>([[1, 0]]);
  const steps: Map<number, number>[] = [];
  for (let d = 0; d <= most; d++) {
    steps.push(new Map(reach));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (reach.get(k - 1) ?? -1) < (reach.get(k + 1) ?? -1));
      let x = down ? (reach.get(k + 1) ?? 0) : (reach.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      reach.set(k, x);
      if (x >= n && y >= m) return walkBack(steps, n, m);
    }
  }
  return [];
}
function walkBack(steps: readonly Map<number, number>[], n: number, m: number): [number, number][] {
  const pairs: [number, number][] = [];
  let x = n;
  let y = m;
  for (let d = steps.length - 1; d >= 0; d--) {
    const reach = steps[d] as Map<number, number>;
    const k = x - y;
    const down = k === -d || (k !== d && (reach.get(k - 1) ?? -1) < (reach.get(k + 1) ?? -1));
    const previous = down ? k + 1 : k - 1;
    const fromX = reach.get(previous) ?? 0;
    const fromY = fromX - previous;
    while (x > fromX && y > fromY && x > 0 && y > 0) {
      x--;
      y--;
      pairs.push([x, y]);
    }
    if (d === 0) break;
    x = fromX;
    y = fromY;
  }
  return pairs.reverse();
}

/** The text with these edits in it; edits that touch an earlier one are left out. */
export function withEdits(text: string, edits: readonly TextEdit[]): string {
  let out = "";
  let read = 0;
  for (const edit of [...edits].sort((a, b) => a.from - b.from || a.to - b.to)) {
    if (edit.from < read) continue;
    out += text.slice(read, edit.from) + edit.text;
    read = edit.to;
  }
  return out + text.slice(read);
}

const BLANK = /^\s*$/;

/**
 * An edit as a suggestion keeps it, with the anchor of its words. What only adds or only takes away is kept with a word beside
 * it, so that there are words to find before it is accepted, and after.
 */
export function replacementOf(
  text: string,
  edit: TextEdit,
): { readonly change: TextReplacement; readonly anchor: TextAnchor } | undefined {
  let { from, to } = edit;
  let replacement = edit.text;
  if (BLANK.test(text.slice(from, to)) || BLANK.test(replacement)) {
    const before = text.slice(0, from);
    const after = text.slice(to);
    // A word of the same line first: one across a line break may be changed by an edit of its own.
    const left = /\S+[^\S\n]*$/.exec(before)?.[0];
    const right = left === undefined ? /^[^\S\n]*\S+/.exec(after)?.[0] : undefined;
    const start = left ?? (right === undefined ? /\S+\s*$/.exec(before)?.[0] : undefined);
    const end = right ?? (start === undefined ? /^\s*\S+/.exec(after)?.[0] : undefined);
    if (start !== undefined) {
      from -= start.length;
      replacement = start + replacement;
    } else if (end !== undefined) {
      to += end.length;
      replacement += end;
    } else return undefined;
  }
  return {
    change: { quote: text.slice(from, to), prefix: "", suffix: "", replacement },
    anchor: anchorOf(text, from, to),
  };
}

/** Where a place of the text is in the text with these edits in it; a place inside one of them is at its end. */
export function offsetWith(edits: readonly TextEdit[], offset: number): number {
  let moved = offset;
  for (const { from, to, text } of edits) {
    if (offset >= to && !(from === to && offset === from)) moved += text.length - (to - from);
    else if (offset > from) return moved - offset + from + text.length;
  }
  return moved;
}

/** Where a place of the text with these edits in it is in the text without them: `[from, to]` of the words it stands for. */
export function offsetWithout(
  edits: readonly TextEdit[],
  offset: number,
): readonly [from: number, to: number] {
  let moved = 0;
  for (const { from, to, text } of [...edits].sort((a, b) => a.from - b.from)) {
    const start = from + moved;
    if (offset <= start) break;
    if (offset < start + text.length) return [from, to];
    moved += text.length - (to - from);
  }
  return [offset - moved, offset - moved];
}

/** Where the words of a suggestion are, exactly as it says them, or nothing: it is made there and nowhere else. */
export function placeOfReplacement(
  text: string,
  change: TextReplacement,
  anchor: TextAnchor | undefined,
): { readonly from: number; readonly to: number } | undefined {
  const whole = change.prefix + change.quote + change.suffix;
  const first = text.indexOf(whole);
  if (first < 0) return undefined;
  const from = first + change.prefix.length;
  if (anchor === undefined)
    return text.indexOf(whole, first + 1) >= 0
      ? undefined
      : { from, to: from + change.quote.length };
  const place = findPlace(text, anchor);
  if (place?.same !== true) return undefined;
  // The place leaves out the white space at the ends of the words.
  const start = place.from - (anchor.exact.length - anchor.exact.trimStart().length);
  return text.startsWith(change.quote, start) &&
    text.slice(0, start).endsWith(change.prefix) &&
    text.startsWith(change.suffix, start + change.quote.length)
    ? { from: start, to: start + change.quote.length }
    : undefined;
}
