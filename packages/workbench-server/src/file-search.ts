/** The matching half of Search in files: the pattern the options mean, and the lines of one text that hold it. No I/O. */
import { InvalidParams } from "./errors.js";
import type { Methods } from "./methods.js";

/** A line is shown around its first match, this long at most. */
const SHOWN = 160;
const BEFORE = 32;

export function searchPattern(params: Methods["files.search"]["params"]): RegExp {
  const source = params.regex ? params.query : params.query.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  // A word is letters, digits and `_` of any alphabet, which `\b` does not know.
  const whole = params.wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])` : source;
  try {
    return new RegExp(whole, params.matchCase ? "gu" : "giu");
  } catch {
    throw new InvalidParams("query: not a valid regular expression");
  }
}

/** The lines with a match, at most `limit` matches in all. Lines are counted from 1; an empty match is not one. */
export function searchLines(
  text: string,
  pattern: RegExp,
  limit: number,
): { line: number; text: string; ranges: [number, number][] }[] {
  const hits: { line: number; text: string; ranges: [number, number][] }[] = [];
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
