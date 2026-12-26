import type { Row } from "../../outputs/types";
import type { Sel } from "./cellops.ts";

/**
 * Shift+R (JupyterLab's `toggle-render-side-by-side-current`, ADR-0064): a Markdown cell drawn beside its source. It is how the cell
 * is shown, not what it holds: it is kept by the view (the keys of the cells it is on), not in the file, and Z does not undo it.
 */

/** The keys that are still cells of the notebook. */
export const sideBySideKeys = (
  rows: readonly Row[],
  keys: ReadonlySet<string>,
): ReadonlySet<string> => new Set(rows.filter((row) => keys.has(row.key)).map((row) => row.key));

/**
 * The cells beside their source after Shift+R on the selection: when every selected Markdown cell is already beside its source they
 * all go back, otherwise they all go beside it, so one key press always leaves the selection in one state. Code and raw cells change nothing.
 */
export function toggleSideBySide(
  rows: readonly Row[],
  sel: Sel,
  current: ReadonlySet<string>,
): ReadonlySet<string> {
  const first = rows.findIndex((row) => row.key === sel.from);
  const last = rows.findIndex((row) => row.key === sel.to);
  if (first < 0 || last < first) return current;
  const mine = rows.slice(first, last + 1).filter((row) => row.cell.cell_type === "markdown");
  if (mine.length === 0) return current;
  const next = new Set(current);
  const off = mine.every((row) => current.has(row.key));
  for (const row of mine) {
    if (off) next.delete(row.key);
    else next.add(row.key);
  }
  return next;
}
