/** The rows of a change in whole lines, or of code as it is: what `LineDiff` draws. Pure, so it is tested without a browser. */

import { changedRuns } from "@kinquiria/formats";

export interface DiffPart {
  readonly text: string;
  /** The part that differs inside a changed line. */
  readonly mark?: boolean;
}
export interface DiffRow {
  /** `" "` for the code a run shows, `-` and `+` for an edit. */
  readonly sign: " " | "-" | "+";
  readonly parts: readonly DiffPart[];
  /** Its line in the text it is of, for a comparison of whole texts. */
  readonly line?: number;
}

const WORD = /[A-Za-z0-9_]/;

/** The line `before` shown as removed and `after` as added, the differing middle of the pair marked. */
function changedPair(before: string, after: string): [DiffRow, DiffRow] {
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < shortest - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  // Whole words are marked, never half of one.
  while (start > 0 && WORD.test(before[start - 1] ?? "") && WORD.test(before[start] ?? "")) start--;
  while (
    end > 0 &&
    WORD.test(before[before.length - end] ?? "") &&
    WORD.test(before[before.length - end - 1] ?? "")
  )
    end--;
  const parts = (text: string): DiffPart[] =>
    [
      { text: text.slice(0, start) },
      { text: text.slice(start, text.length - end), mark: true },
      { text: text.slice(text.length - end) },
    ].filter((part) => part.text !== "");
  return [
    { sign: "-", parts: parts(before) },
    { sign: "+", parts: parts(after) },
  ];
}

/** A run of lines that went and lines that came: in pairs when they are as many, the differing middle of each marked. */
function rowsOfRun(removed: readonly string[], added: readonly string[], a0: number, b0: number) {
  if (removed.length === added.length)
    return removed.flatMap((line, k) => {
      const [minus, plus] = changedPair(line, added[k] ?? "");
      return [
        { ...minus, line: a0 + k + 1 },
        { ...plus, line: b0 + k + 1 },
      ];
    });
  const whole = (sign: "-" | "+", from: number) => (text: string, k: number) => ({
    sign,
    parts: [{ text, mark: true }],
    line: from + k + 1,
  });
  return [...removed.map(whole("-", a0)), ...added.map(whole("+", b0))];
}

// An empty cell has no line to remove: a cell that is added is all additions.
const linesOf = (text: string): string[] => (text === "" ? [] : text.split("\n"));

/** The lines an edit takes away and puts in; the lines it keeps are not shown, as in the mockup. */
export function changeRows(before: string, after: string): DiffRow[] {
  const a = linesOf(before);
  const b = after.split("\n");
  return changedRuns(a, b).flatMap(({ a0, a1, b0, b1 }) =>
    rowsOfRun(a.slice(a0, a1), b.slice(b0, b1), a0, b0).map(({ sign, parts }) => ({ sign, parts })),
  );
}

/** One place where two texts differ, with some lines around it. */
export interface Difference {
  /** The line of the second text it is at, 1-based. */
  readonly line: number;
  readonly rows: readonly DiffRow[];
  /** The second text with this place as the first text has it. */
  readonly taken: () => string;
}

const AROUND = 3;

/** Where two whole texts differ. The way a line ends is not a difference: it is told apart from what is written. */
export function differences(before: string, after: string): Difference[] {
  const eol = /\r\n/.test(after) ? "\r\n" : "\n";
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const runs = changedRuns(a, b);
  // The end of the last line is not a line more.
  const last = b.at(-1) === "" ? b.length - 1 : b.length;
  const kept = (from: number, to: number): DiffRow[] =>
    b.slice(from, to).map((text, k) => ({ sign: " ", parts: [{ text }], line: from + k + 1 }));
  return runs.map(({ a0, a1, b0, b1 }, at) => ({
    line: Math.min(b0 + 1, b.length),
    rows: [
      ...kept(Math.max(runs[at - 1]?.b1 ?? 0, b0 - AROUND), b0),
      ...rowsOfRun(a.slice(a0, a1), b.slice(b0, b1), a0, b0),
      ...kept(b1, Math.min(runs[at + 1]?.b0 ?? last, b1 + AROUND)),
    ],
    taken: () => [...b.slice(0, b0), ...a.slice(a0, a1), ...b.slice(b1)].join(eol),
  }));
}

/** The code a run asks for, every line as it is. */
export const codeRows = (code: string): DiffRow[] =>
  code.split("\n").map((line) => ({ sign: " ", parts: [{ text: line }] }));
