import {
  applyCellEdits,
  changeDelimiter,
  deleteColumns,
  deleteRows,
  duplicateColumn,
  duplicateRow,
  insertColumn,
  insertRows,
  moveColumn,
  moveRow,
  parseCsv,
  removeDuplicateRows,
  trimWhitespace,
} from "@kinquiria/formats";

/** A cell of the file's table: data row `row` (0 is the first row under the header) and column `col`. */
export interface Cell {
  readonly row: number;
  readonly col: number;
}

export type Delimiter = "," | "\t" | ";";

/** The table the text holds: its header and its rows as wide as the header. */
export function tableOf(text: string, delimiter: Delimiter) {
  const [columns = [], ...body] = parseCsv(text, delimiter);
  const rows = body.map((row) => columns.map((_, index) => row[index] ?? ""));
  return { columns, rows };
}

/** `count` empty rows after data row `after`; -1 puts them right under the header. */
export function addRows(text: string, delimiter: Delimiter, after: number, count: number): string {
  return insertRows(text, after + 1, count, delimiter);
}

/** Removes data rows (0-based), all in one pass. */
export function removeRows(text: string, delimiter: Delimiter, rows: readonly number[]): string {
  return deleteRows(
    text,
    rows.map((row) => row + 1),
    delimiter,
  );
}

/** A copy of data row `row` right under it. */
export function copyRow(text: string, delimiter: Delimiter, row: number): string {
  return duplicateRow(text, row + 1, delimiter);
}

/** Moves data row `row` to be data row `to`. */
export function shiftRow(text: string, delimiter: Delimiter, row: number, to: number): string {
  return moveRow(text, row + 1, to + 1, delimiter);
}

/** Cells of the file changed in one go: a row of -1 is the header (a column's name). Two edits of one cell: the last wins. */
export function setCells(
  text: string,
  delimiter: Delimiter,
  edits: readonly { readonly row: number; readonly col: number; readonly value: string }[],
): string {
  const last = new Map<string, { row: number; col: number; value: string }>();
  for (const edit of edits) last.set(`${edit.row},${edit.col}`, { ...edit, row: edit.row + 1 });
  return applyCellEdits(text, [...last.values()], delimiter);
}

/** A copy of column `col` right after it. */
export function copyColumn(text: string, delimiter: Delimiter, col: number): string {
  return duplicateColumn(text, col, delimiter);
}

export function removeColumns(text: string, delimiter: Delimiter, cols: readonly number[]): string {
  return deleteColumns(text, cols, delimiter);
}

export function shiftColumn(text: string, delimiter: Delimiter, from: number, to: number): string {
  return moveColumn(text, from, to, delimiter);
}

export function dropDuplicateRows(text: string, delimiter: Delimiter) {
  return removeDuplicateRows(text, delimiter);
}

export function trim(text: string, delimiter: Delimiter): string {
  return trimWhitespace(text, delimiter);
}

/** The same table with another delimiter. */
export function withDelimiter(text: string, from: Delimiter, to: Delimiter): string {
  return changeDelimiter(text, from, to);
}

/** The same table with every line of it ended this way; a line break inside a quoted cell is content and stays. */
export function withEol(text: string, eol: "LF" | "CRLF"): string {
  const end = eol === "CRLF" ? "\r\n" : "\n";
  return text
    .split(/("(?:[^"]|"")*")/)
    .map((part, at) => (at % 2 === 1 ? part : part.replace(/\r?\n/g, end)))
    .join("");
}

/** The name of a column the person adds: one the header does not have yet. */
export function newColumnName(columns: readonly string[]): string {
  let name = "new_column";
  for (let n = 2; columns.includes(name); n++) name = `new_column_${n}`;
  return name;
}

/** An empty column after column `after`; -1 puts it first. */
export function addColumn(
  text: string,
  delimiter: Delimiter,
  after: number,
  columns: readonly string[],
): string {
  return insertColumn(text, after, newColumnName(columns), delimiter);
}
