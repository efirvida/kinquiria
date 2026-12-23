/** Lines of a script, 1-based, the last included. */
export interface Lines {
  readonly from: number;
  readonly to: number;
}

/** The mark that begins a block, as Spyder, VS Code and Jupytext read it (`# %%`, a title after it). */
const MARK = /^# ?%%/;
const linesOf = (text: string): string[] => text.split(/\r?\n/);

/** The lines that begin a block. Pure, as everything here. */
export const blockStarts = (text: string): number[] =>
  linesOf(text).flatMap((line, at) => (MARK.test(line) ? [at + 1] : []));

/**
 * The block of a line: from its `# %%`, or from the first line when none is above it, to the line before the next one, without the
 * blank lines it ends with. A script with no mark is one block.
 */
export function blockAt(text: string, line: number): Lines {
  const lines = linesOf(text);
  const starts = blockStarts(text);
  const from = starts.findLast((start) => start <= line) ?? 1;
  let to = (starts.find((start) => start > line) ?? lines.length + 1) - 1;
  while (to > from && lines[to - 1]?.trim() === "") to--;
  return { from, to };
}

/** The first line of the block after this line's; none when it is the last. */
export const nextBlock = (text: string, line: number): number | undefined =>
  blockStarts(text).find((start) => start > line);

/** Whether some of these lines would do something: a comment or a blank line alone has nothing to run. */
export const hasCode = (text: string, { from, to }: Lines): boolean =>
  linesOf(text)
    .slice(from - 1, to)
    .some((line) => line.trim() !== "" && !line.trim().startsWith("#"));

interface Place {
  readonly line: number;
  readonly column: number;
}
/** What F9 runs: the selected part of a line, the selected lines whole, or the line of the caret. */
export function selectedLines(selection: { from: Place; to: Place }): Lines & {
  /** 1-based, the last one not included. */
  readonly columns?: { readonly from: number; readonly to: number };
  /** Nothing was selected: the caret goes on to the next line. */
  readonly caret: boolean;
} {
  const { from, to } = selection;
  if (from.line === to.line)
    return from.column === to.column
      ? { from: from.line, to: from.line, caret: true }
      : {
          from: from.line,
          to: to.line,
          columns: { from: from.column, to: to.column },
          caret: false,
        };
  // A selection that ends at the start of a line does not hold that line.
  return { from: from.line, to: to.column === 1 ? to.line - 1 : to.line, caret: false };
}
