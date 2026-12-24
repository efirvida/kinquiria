/** The rows of a change in whole lines, or of code as it is: what `LineDiff` draws. Pure, so it is tested without a browser. */

export interface DiffPart {
  readonly text: string;
  /** The part that differs inside a changed line. */
  readonly mark?: boolean;
}
export interface DiffRow {
  /** `" "` for the code a run shows, `-` and `+` for an edit. */
  readonly sign: " " | "-" | "+";
  readonly parts: readonly DiffPart[];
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

/** The lines an edit takes away and puts in; the lines it keeps are not shown, as in the mockup. */
export function changeRows(before: string, after: string): DiffRow[] {
  // An empty cell has no line to remove: a cell that is added is all additions.
  const a = before === "" ? [] : before.split("\n");
  const b = after.split("\n");
  // Longest common subsequence of lines, so only what really changed is listed.
  const rowsOfTable = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  const common = (i: number, j: number): number => rowsOfTable[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    const row = rowsOfTable[i];
    if (row === undefined) continue;
    for (let j = b.length - 1; j >= 0; j--)
      row[j] =
        a[i] === b[j] ? common(i + 1, j + 1) + 1 : Math.max(common(i + 1, j), common(i, j + 1));
  }
  const rows: DiffRow[] = [];
  let removed: string[] = [];
  let added: string[] = [];
  const flush = () => {
    const pairs = Math.min(removed.length, added.length);
    if (removed.length === added.length)
      for (let k = 0; k < pairs; k++) rows.push(...changedPair(removed[k] ?? "", added[k] ?? ""));
    else {
      for (const line of removed) rows.push({ sign: "-", parts: [{ text: line, mark: true }] });
      for (const line of added) rows.push({ sign: "+", parts: [{ text: line, mark: true }] });
    }
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && common(i + 1, j) >= common(i, j + 1)))
      removed.push(a[i++] ?? "");
    else added.push(b[j++] ?? "");
  }
  flush();
  return rows;
}

/** The code a run asks for, every line as it is. */
export const codeRows = (code: string): DiffRow[] =>
  code.split("\n").map((line) => ({ sign: " ", parts: [{ text: line }] }));
