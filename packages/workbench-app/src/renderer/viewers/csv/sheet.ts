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

export const isNumber = (value: string): boolean => NUMBER.test(value.trim());

/** The type the non-empty values of a column agree on: all numbers, all dates, else text; nothing, empty. */
export function typeOf(values: readonly string[]): ColumnType {
  let kind: ColumnType = "empty";
  for (const raw of values) {
    const value = raw.trim();
    if (value === "") continue;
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

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/**
 * The rows in the order of the sorts, as indexes into `rows` (the first sort first; ties keep the file's order; empty
 * cells go last whichever way it is sorted). Filters are the grid's own and only hide rows, so they are not here.
 */
export function viewRows(
  rows: readonly (readonly string[])[],
  types: readonly ColumnType[],
  sorts: readonly Sort[],
): number[] {
  const kept = rows.map((_, index) => index);
  if (sorts.length === 0) return kept;
  return kept.sort((a, b) => {
    for (const { col, dir } of sorts) {
      const x = rows[a]?.[col] ?? "";
      const y = rows[b]?.[col] ?? "";
      const xe = x.trim() === "";
      const ye = y.trim() === "";
      if (xe || ye) {
        if (xe && ye) continue;
        return xe ? 1 : -1;
      }
      const numeric = types[col] === "number" && isNumber(x) && isNumber(y);
      const order = numeric ? Number(x) - Number(y) : collator.compare(x, y);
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
  rows: readonly (readonly string[])[],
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
