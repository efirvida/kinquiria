import type { Phase, Row } from "./types";

// Local rather than imported: this module is tested by node, which resolves no extensionless import.
const textOf = (cell: { readonly source: string | readonly string[] }): string =>
  typeof cell.source === "string" ? cell.source : cell.source.join("");

/** Why a Run all ended. */
export type RunAllEnd = "done" | "error" | "cancelled" | "stopped";

/**
 * The cells Run all will run, in the document's order: every code cell whose source is not empty.
 * Cells the agent wrote are included — whether they should be is an open question for the owner.
 */
export const cellsToRun = (rows: readonly Row[]): string[] =>
  rows
    .filter((row) => row.cell.cell_type === "code" && textOf(row.cell).trim() !== "")
    .map((row) => row.key);

/**
 * Runs the cells one after another through the same path a cell's own Run takes, and stops at the
 * first one that does not finish ok. `stopped` is asked before each cell: Interrupt and Restart
 * end the sequence by answering true. A cell edited or deleted meanwhile is looked up again by key.
 */
export async function runAll(input: {
  keys: readonly string[];
  rowOf(key: string): Row | undefined;
  /** Runs the cell and answers how it ended; `undefined` when it could not start (the tab closed, the save failed). */
  run(row: Row): Promise<Phase | undefined>;
  stopped(): boolean;
}): Promise<{ ran: number; end: RunAllEnd }> {
  let ran = 0;
  for (const key of input.keys) {
    if (input.stopped()) return { ran, end: "stopped" };
    const row = input.rowOf(key);
    if (row === undefined || row.cell.cell_type !== "code" || textOf(row.cell).trim() === "")
      continue;
    const phase = await input.run(row);
    if (phase === undefined) return { ran, end: "stopped" };
    ran++;
    if (phase === "cancelled") return { ran, end: "cancelled" };
    if (phase !== "ok") return { ran, end: "error" };
  }
  return { ran, end: input.stopped() ? "stopped" : "done" };
}
