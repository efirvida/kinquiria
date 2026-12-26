import type { NbOutput, Row } from "../../outputs/types";

/** A figure among the outputs of the notebook, for the list of plots in the dock. */
export interface Plot {
  readonly key: string;
  /** Its cell, counted from one, and its place among the cell's outputs. */
  readonly cell: number;
  readonly output: number;
  /** What the person called it in the code (`plt.title("…")`), when they did. */
  readonly title: string | undefined;
}

const TITLE = /\.(?:set_title|suptitle|title)\(\s*[rRuUbBfF]?(["'])((?:(?!\1).)+)\1/g;

const isFigure = (output: NbOutput): boolean =>
  (output.output_type === "display_data" || output.output_type === "execute_result") &&
  ((output.data as Record<string, unknown>)["image/png"] !== undefined ||
    (output.data as Record<string, unknown>)["image/svg+xml"] !== undefined);

/** The figures of a notebook, in the order of its cells. The titles of a cell go to its figures in order. Pure. */
export function plotsOf(rows: readonly Row[]): Plot[] {
  return rows.flatMap((row, index) => {
    if (row.cell.cell_type !== "code") return [];
    const { source, outputs } = row.cell;
    const titles = [...(typeof source === "string" ? source : source.join("")).matchAll(TITLE)].map(
      // A title with a value in it (an f-string) is not known without running the cell.
      (found) => (found[2]?.includes("{") === true ? undefined : found[2]),
    );
    let seen = 0;
    return (outputs as readonly NbOutput[]).flatMap((output, at) =>
      isFigure(output)
        ? [{ key: row.key, cell: index + 1, output: at, title: titles[seen++] }]
        : [],
    );
  });
}
