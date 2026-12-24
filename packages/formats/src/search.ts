/**
 * Search and replace in the text of files: the pattern the options mean, the lines of one text that hold it, and the text with
 * some of them replaced. The server searches the project with it, and the window replaces what it was shown. No I/O.
 */

import { compileGlob } from "./associations.js";

export interface TextSearch {
  readonly query: string;
  readonly matchCase?: boolean | undefined;
  readonly wholeWord?: boolean | undefined;
  readonly regex?: boolean | undefined;
}
/** A line that holds what is looked for; `ranges` are the matches in `text`, which is the line cut around the first one. */
export interface SearchHit {
  readonly line: number;
  readonly text: string;
  readonly ranges: readonly (readonly [number, number])[];
}

/** A line is shown around its first match, this long at most. */
const SHOWN = 160;
const BEFORE = 32;

/** Throws a `SyntaxError` when the regular expression is not one. */
export function searchPattern(params: TextSearch): RegExp {
  const source = params.regex ? params.query : params.query.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  // A word is letters, digits and `_` of any alphabet, which `\b` does not know.
  const whole = params.wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])` : source;
  return new RegExp(whole, params.matchCase ? "gu" : "giu");
}

const LINE_END = /(\r\n|\n|\r)/;

/** The lines with a match, at most `limit` matches in all. Lines are counted from 1; an empty match is not one. */
export function searchLines(text: string, pattern: RegExp, limit: number): SearchHit[] {
  const hits: SearchHit[] = [];
  let left = limit;
  for (const [index, line] of text.split(/\r\n|\n|\r/).entries()) {
    if (left <= 0) break;
    const ranges: [number, number][] = [];
    for (const match of line.matchAll(pattern)) {
      if (match[0] === "") continue;
      ranges.push([match.index, match.index + match[0].length]);
      if (--left === 0) break;
    }
    const first = ranges[0];
    if (first === undefined) continue;
    const trimmed = line.length - line.trimStart().length;
    const from = line.length - trimmed <= SHOWN ? trimmed : Math.max(trimmed, first[0] - BEFORE);
    const start = Math.min(from, first[0]);
    const lead = start > trimmed ? "…" : "";
    const shown = line.slice(start, start + SHOWN);
    hits.push({
      line: index + 1,
      text: `${lead}${shown}${start + SHOWN < line.length ? "…" : ""}`,
      ranges: ranges
        .filter(([at]) => at < start + SHOWN)
        .map(([at, end]) => [at - start + lead.length, Math.min(end - start, SHOWN) + lead.length]),
    });
  }
  return hits;
}

/**
 * What takes the place of the match at `at` of a line: the words as they are, or with `$1` and the like filled in for a
 * regular expression. The line is asked for because a pattern can look at what is around its match.
 */
export function replacementFor(
  search: TextSearch,
  replacement: string,
): (line: string, at: number, match: string) => string {
  if (!search.regex) return () => replacement;
  const { source, flags } = searchPattern(search);
  const here = new RegExp(source, flags.replace("g", "y"));
  return (line, at, match) => {
    here.lastIndex = at;
    const made = line.replace(here, replacement);
    return made.slice(at, made.length - (line.length - at - match.length));
  };
}

/**
 * The text with every match replaced in the lines given, which are lines as they were found: one that says something else now
 * is left as it is. `replaced` counts the matches.
 */
export function replaceInText(
  text: string,
  search: TextSearch,
  replacement: string,
  hits: readonly SearchHit[],
): { readonly text: string; readonly replaced: number } {
  const pattern = searchPattern(search);
  const put = replacementFor(search, replacement);
  const now = new Map(
    searchLines(text, pattern, Number.POSITIVE_INFINITY).map((hit) => [hit.line, hit.text]),
  );
  const wanted = new Set(
    hits.filter((hit) => now.get(hit.line) === hit.text).map((hit) => hit.line),
  );
  let replaced = 0;
  // The ends of the lines are kept as they are: the odd pieces of the split.
  const parts = text.split(LINE_END).map((part, at) => {
    if (at % 2 === 1 || !wanted.has(at / 2 + 1)) return part;
    let made = "";
    let from = 0;
    for (const { 0: match, index } of part.matchAll(pattern)) {
      if (match === "") continue;
      replaced++;
      made += part.slice(from, index) + put(part, index, match);
      from = index + match.length;
    }
    return made + part.slice(from);
  });
  return { text: parts.join(""), replaced };
}

/** What a search finds in the files, with the texts that are open and not saved in place of what the disk has. */
export function withOpenTexts<
  F extends { readonly path: string; readonly hits: readonly SearchHit[] },
>(
  files: readonly F[],
  search: TextSearch,
  open: readonly { readonly path: string; readonly text: string }[],
): (F | { path: string; hits: SearchHit[] })[] {
  const pattern = searchPattern(search);
  const texts = new Map(open.map(({ path, text }) => [path, text]));
  const found = new Set(files.map(({ path }) => path));
  const again = (text: string) => searchLines(text, pattern, 500);
  return [
    ...files.map((file) => {
      const text = texts.get(file.path);
      return text === undefined ? file : { ...file, hits: again(text) };
    }),
    ...open
      .filter(({ path }) => !found.has(path))
      .map(({ path, text }) => ({ path, hits: again(text) })),
  ].filter(({ hits }) => hits.length > 0);
}

/**
 * Which files a search looks in: globs or folders with commas between (`*.tex, data/`). Nothing written means every file;
 * `undefined` is what cannot be understood.
 */
export function onlyIn(words: string): ((path: string) => boolean) | undefined {
  const globs = splitGlobs(words).map((glob) =>
    compileGlob(glob.endsWith("/") ? `${glob}**` : glob),
  );
  if (globs.some((glob) => !glob.ok)) return undefined;
  if (globs.length === 0) return () => true;
  return (path) => globs.some((glob) => glob.ok && glob.test(path));
}

/** A comma inside `{a,b}` is not between two globs. */
const splitGlobs = (words: string): string[] =>
  words
    .split(/,(?![^{]*\})/)
    .map((glob) => glob.trim())
    .filter((glob) => glob !== "");
