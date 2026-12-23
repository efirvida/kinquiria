import type { Filter, Sort } from "./sheet.ts";

/** How the table is looked at: none of it is in the file. Columns are file columns (0-based), whatever is hidden. */
export interface View {
  readonly sorts: readonly Sort[];
  /** By column: a row is shown when every filter keeps it. */
  readonly filters: Readonly<Record<number, Filter>>;
  readonly hidden: readonly number[];
  readonly widths: Readonly<Record<number, number>>;
  /** How many of the first shown columns stay in view when the table scrolls sideways. */
  readonly frozen: number;
  /** The names of the columns go away with the rows. */
  readonly loose: boolean;
}

export const NO_VIEW: View = {
  sorts: [],
  filters: {},
  hidden: [],
  widths: {},
  frozen: 0,
  loose: false,
};

/** The view after the columns moved: `map(old)` is the column's new place, or undefined when it is gone. */
export function remapView(view: View, map: (col: number) => number | undefined): View {
  const mapRecord = <T>(record: Readonly<Record<number, T>>): Record<number, T> => {
    const next: Record<number, T> = {};
    for (const [key, value] of Object.entries(record)) {
      const to = map(Number(key));
      if (to !== undefined) next[to] = value;
    }
    return next;
  };
  return {
    ...view,
    widths: mapRecord(view.widths),
    filters: mapRecord(view.filters),
    sorts: view.sorts.flatMap((sort) => {
      const to = map(sort.col);
      return to === undefined ? [] : [{ ...sort, col: to }];
    }),
    hidden: view.hidden.flatMap((col) => {
      const to = map(col);
      return to === undefined ? [] : [to];
    }),
  };
}

/** The view after a column was inserted at `at` (the old columns from `at` on move right). */
export const afterInsert = (view: View, at: number): View =>
  remapView(view, (col) => (col >= at ? col + 1 : col));

/** The view after the columns in `gone` were deleted. */
export const afterDelete = (view: View, gone: readonly number[]): View =>
  remapView(view, (col) =>
    gone.includes(col) ? undefined : col - gone.filter((other) => other < col).length,
  );

/** The view after column `from` was moved so that it sits at `to`. */
export const afterMove = (view: View, from: number, to: number): View =>
  remapView(view, (col) => {
    if (col === from) return to;
    if (from < to && col > from && col <= to) return col - 1;
    if (from > to && col >= to && col < from) return col + 1;
    return col;
  });
