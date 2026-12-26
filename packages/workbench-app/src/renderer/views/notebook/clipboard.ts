import type { NbCell } from "../../outputs/types";

/**
 * The cells of the last X or C, kept for the whole app: a cell copied in one open notebook is pasted in
 * another (Jupyter's cell clipboard). Cells are never changed in place, so holding them is holding a copy.
 */
let held: readonly NbCell[] = [];

export const clipboard = {
  get cells(): readonly NbCell[] {
    return held;
  },
  hold(cells: readonly NbCell[]): void {
    held = cells;
  },
};
