import {
  applyCellEdits,
  deleteColumn,
  deleteRow,
  insertColumn,
  insertRow,
  parseCsv,
  summarizeColumns,
} from "@kinquiria/formats";

/** A cell of the table: data row `row` (0 is the first row under the header) and column `col`. */
export interface Cell {
  readonly row: number;
  readonly col: number;
}

export type Delimiter = "," | "\t";

/** The table the text holds: its header, its rows as wide as the header, and the summary of every column. */
export function tableOf(text: string, delimiter: Delimiter) {
  const [columns = [], ...body] = parseCsv(text, delimiter);
  const rows = body.map((row) => columns.map((_, index) => row[index] ?? ""));
  return { columns, rows, summary: summarizeColumns(columns, rows) };
}

/** The text with one cell changed: that cell's bytes are rewritten, and only that cell is quoted anew (ADR-0060 §5). */
export function setCell(text: string, delimiter: Delimiter, cell: Cell, value: string): string {
  return applyCellEdits(text, [{ row: cell.row + 1, col: cell.col, value }], delimiter);
}

/** An empty row after data row `after`; -1 puts it right under the header. */
export function addRow(text: string, delimiter: Delimiter, after: number): string {
  return insertRow(text, after + 1, delimiter);
}

export function removeRow(text: string, delimiter: Delimiter, row: number): string {
  return deleteRow(text, row + 1, delimiter);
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

export function removeColumn(text: string, delimiter: Delimiter, col: number): string {
  return deleteColumn(text, col, delimiter);
}
