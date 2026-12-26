/** What changed in the texts of a manuscript, as a list somebody can read: the file, the line there is now, before and after. */
import { changedRuns } from "@kinquiria/formats";

export interface ChangedPassage {
  readonly path: string;
  /** In the text there is now. */
  readonly line: number;
  readonly before: string;
  readonly after: string;
}

/** The most of a passage that is given, and the words kept around what differs in a longer one. */
const MOST_CHARS = 900;
const AROUND = 150;

export function changedPassages(path: string, before: string, after: string): ChangedPassage[] {
  const [a, b] = [before.split(/\r?\n/), after.split(/\r?\n/)];
  return changedRuns(a, b).flatMap(({ a0, a1, b0, b1 }) => {
    const [was, is] = [a.slice(a0, a1).join("\n"), b.slice(b0, b1).join("\n")];
    if (was.replace(/\s+/g, " ").trim() === is.replace(/\s+/g, " ").trim()) return [];
    return [{ path, line: Math.min(b0 + 1, b.length), ...shortened(was, is) }];
  });
}

/** A paragraph is one line in LaTeX: of a long one, the part that differs. */
function shortened(before: string, after: string): { before: string; after: string } {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (end < shortest - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const part = (text: string) => {
    if (text.length <= MOST_CHARS) return text;
    const from = Math.max(0, start - AROUND);
    const to = Math.min(text.length, text.length - end + AROUND, from + MOST_CHARS);
    return `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
  };
  return { before: part(before), after: part(after) };
}
