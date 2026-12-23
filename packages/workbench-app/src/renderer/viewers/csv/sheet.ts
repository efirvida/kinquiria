import { parseCsv } from "@kinquiria/formats";

/** A cell in view coordinates: the row's place in the rows shown (after filters and sort) and the column's place among the columns shown. */
export interface Cell {
  readonly row: number;
  readonly col: number;
}

/** What the content of a column looks like: a hint for the person, never a format (no cell is rewritten by it). */
export type ColumnType = "text" | "number" | "date" | "empty";

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const DATE =
  /^(\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?|\d{1,2}\/\d{1,2}\/\d{2,4})$/;

/** A cell with no value: empty, or the `NA` that statistics programs write for it. Both are shown as NA. */
export const isMissing = (value: string): boolean => {
  const said = value.trim();
  return said === "" || said === "NA";
};

/** The rows of a table; one of a large file that has not arrived yet is `undefined`. */
export type Rows = readonly (readonly string[] | undefined)[];

export const isNumber = (value: string): boolean => NUMBER.test(value.trim());

/** The type the values that are there of a column agree on: all numbers, all dates, else text; nothing, empty. */
export function typeOf(rows: Rows, col: number): ColumnType {
  let kind: ColumnType = "empty";
  for (const row of rows) {
    const value = (row?.[col] ?? "").trim();
    if (isMissing(value)) continue;
    const this_: ColumnType = NUMBER.test(value) ? "number" : DATE.test(value) ? "date" : "text";
    if (kind === "empty") kind = this_;
    else if (kind !== this_) return "text";
    if (kind === "text") return "text";
  }
  return kind;
}

export interface Sort {
  readonly col: number;
  readonly dir: "asc" | "desc";
}

/** What a column's filter keeps ("Show rows where batch …"). */
export type Filter =
  | { readonly how: "oneOf"; readonly values: readonly string[] }
  | { readonly how: "contains" | "equal"; readonly value: string }
  | { readonly how: "between"; readonly from: string; readonly to: string }
  | { readonly how: "empty" | "filled" };

/** The test of a filter; "one of" and "equal" compare what is shown, so every cell with no value is one value. */
export function filterTest(filter: Filter): (value: string) => boolean {
  switch (filter.how) {
    case "oneOf": {
      const values = new Set(filter.values);
      return (value) => values.has(isMissing(value) ? "" : value);
    }
    case "contains": {
      const words = filter.value.trim().toLowerCase();
      return (value) => value.toLowerCase().includes(words);
    }
    case "equal": {
      const wanted = filter.value.trim();
      return (value) =>
        isNumber(wanted) && isNumber(value)
          ? Number(value) === Number(wanted)
          : collator.compare(value.trim(), wanted) === 0;
    }
    case "between": {
      const { from, to } = filter;
      return (value) => {
        if (isMissing(value)) return false;
        const type = isNumber(value) ? "number" : "text";
        return (
          (from.trim() === "" || compareValues(value, from.trim(), type) >= 0) &&
          (to.trim() === "" || compareValues(value, to.trim(), type) <= 0)
        );
      };
    }
    case "empty":
      return isMissing;
    case "filled":
      return (value) => !isMissing(value);
  }
}

/** The different values of a column with how many rows have each, in order; "" stands for no value, and comes last. */
export function valuesOf(rows: Rows, col: number): readonly (readonly [string, number])[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row) continue;
    const value = row[col] ?? "";
    const key = isMissing(value) ? "" : value;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : collator.compare(a, b)));
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Compares two values as a column of this type is read: numbers by size, words as people order them. */
export function compareValues(a: string, b: string, type: ColumnType | undefined): number {
  return type === "number" && isNumber(a) && isNumber(b)
    ? Number(a) - Number(b)
    : collator.compare(a, b);
}

/**
 * The rows that pass the filters, in the order of the sorts, as indexes into `rows` (the first sort first; ties keep the
 * file's order; cells with no value go last whichever way it is ordered, and rows that have not arrived after them).
 */
export function viewRows(
  rows: Rows,
  types: readonly ColumnType[],
  sorts: readonly Sort[],
  filters: Readonly<Record<number, Filter>> = {},
): number[] {
  const tests = Object.entries(filters).map(
    ([col, filter]) => [Number(col), filterTest(filter)] as const,
  );
  const kept: number[] = [];
  rows.forEach((row, index) => {
    // A row that has not arrived cannot be judged: it counts once it is here.
    if (tests.length === 0 || (row && tests.every(([col, test]) => test(row[col] ?? ""))))
      kept.push(index);
  });
  if (sorts.length === 0) return kept;
  return kept.sort((a, b) => {
    const left = rows[a];
    const right = rows[b];
    if (!left || !right) return left ? -1 : right ? 1 : a - b;
    for (const { col, dir } of sorts) {
      const x = left[col] ?? "";
      const y = right[col] ?? "";
      const xe = isMissing(x);
      const ye = isMissing(y);
      if (xe || ye) {
        if (xe && ye) continue;
        return xe ? 1 : -1;
      }
      const order = compareValues(x, y, types[col]);
      if (order !== 0) return dir === "asc" ? order : -order;
    }
    return a - b;
  });
}

/** Cells as the clipboard of a spreadsheet holds them: tab between cells, a line per row, quotes only where a cell needs them. */
export function toTsv(grid: readonly (readonly string[])[]): string {
  return grid
    .map((row) =>
      row
        .map((cell) => (/[\t\n\r"]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell))
        .join("\t"),
    )
    .join("\n");
}

/** What a spreadsheet put on the clipboard, as rows of cells; one trailing line ending is not a row. */
export function fromTsv(text: string): string[][] {
  const body = text.replace(/\r?\n$/, "");
  if (body === "") return [[""]];
  // parseCsv drops blank lines; a pasted blank row is one empty cell, so those lines are kept by hand.
  const rows: string[][] = [];
  let pending = "";
  let quotes = 0;
  const lines = body.split(/\r\n|\n|\r/);
  const flush = (chunk: string) => {
    rows.push(chunk === "" ? [""] : (parseCsv(chunk, "\t")[0] ?? [""]));
  };
  for (const line of lines) {
    pending = pending === "" && quotes === 0 ? line : `${pending}\n${line}`;
    quotes = (pending.match(/"/g) ?? []).length % 2;
    if (quotes === 0) {
      flush(pending);
      pending = "";
    }
  }
  if (pending !== "") flush(pending);
  return rows;
}

export interface FindOptions {
  readonly query: string;
  readonly matchCase: boolean;
  readonly wholeCell: boolean;
  readonly regex: boolean;
}

/** The pattern a search means, or why it is not one. */
export function compileFind(options: FindOptions): RegExp | { error: string } | undefined {
  if (options.query === "") return undefined;
  const source = options.regex
    ? options.query
    : options.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return new RegExp(
      options.wholeCell ? `^(?:${source})$` : source,
      options.matchCase ? "g" : "gi",
    );
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Not a valid pattern" };
  }
}

export const matches = (value: string, pattern: RegExp): boolean => value.search(pattern) >= 0;

/** The value with every match replaced; a regular expression may use $1 and the like. */
export function replaceValue(value: string, pattern: RegExp, replacement: string): string {
  return value.replace(pattern, replacement);
}

/** The cells (view coordinates) that match, row by row. */
export function findCells(
  rows: Rows,
  order: readonly number[],
  shownCols: readonly number[],
  pattern: RegExp,
): Cell[] {
  const found: Cell[] = [];
  order.forEach((fileRow, row) => {
    shownCols.forEach((fileCol, col) => {
      if (matches(rows[fileRow]?.[fileCol] ?? "", pattern)) found.push({ row, col });
    });
  });
  return found;
}
