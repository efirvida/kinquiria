/**
 * `<name>.table.json` (ADR-0004, amendment of 2026-12-24): a table of a document as it is printed, beside the values a person
 * corrected and the CSV that is made of them. The CSV writes numbers as programs read them; how they are printed is here.
 */
import { csvCell } from "./csv.js";
import type { TableSpan } from "./pdf-table.js";
import {
  isFields,
  isNumber,
  maybe,
  numbers,
  type PrintedSource,
  sourceProblem,
  words,
} from "./printed-source.js";

export const TABLE_SUFFIX = ".table.json";

export interface TableFile {
  readonly version: 1;
  readonly source: PrintedSource;
  readonly caption?: string;
  /** How many of the first rows are heads. */
  readonly headRows: number;
  /** The cells as they are printed. */
  readonly printed: readonly (readonly string[])[];
  /** The cells a person changed: the row, the column and what they wrote. */
  readonly changed: readonly {
    readonly row: number;
    readonly column: number;
    readonly value: string;
  }[];
  /** The cells that cover others, as they are printed. */
  readonly spans?: readonly TableSpan[];
  /** Where it goes on: the box of each page after the one of `source`. */
  readonly more?: readonly {
    readonly page: number;
    readonly box: readonly [x: number, y: number, width: number, height: number];
  }[];
  /** The model that read them, when the text of the document could not be read. */
  readonly by?: string;
}

const MOST_ROWS = 5000;
const MOST_COLUMNS = 200;

/** What is wrong with a table, the first thing first. */
export function tableProblem(value: unknown): string | undefined {
  if (!isFields(value)) return "expected an object";
  if (value.version !== 1) return "version: this application knows version 1";
  const wrong = sourceProblem(value.source);
  if (wrong !== undefined) return wrong;
  if (![value.caption, value.by].every((one) => maybe(one, words))) return "expected text";
  const { printed, headRows, changed } = value;
  const first = Array.isArray(printed) ? printed[0] : undefined;
  if (
    !Array.isArray(printed) ||
    !Array.isArray(first) ||
    first.length === 0 ||
    first.length > MOST_COLUMNS ||
    printed.length > MOST_ROWS ||
    !printed.every((row) => Array.isArray(row) && row.length === first.length && row.every(words))
  )
    return "printed: expected rows with as many cells";
  if (
    !isNumber(headRows) ||
    !Number.isInteger(headRows) ||
    headRows < 0 ||
    headRows > printed.length
  )
    return "headRows: expected a number of rows";
  if (
    !Array.isArray(changed) ||
    !changed.every(
      (one) =>
        isFields(one) &&
        words(one.value) &&
        typeof (printed[one.row as number] as unknown[] | undefined)?.[one.column as number] ===
          "string",
    )
  )
    return "changed: expected cells of the table";
  if (!maybe(value.spans, (spans) => areSpans(spans, printed as string[][])))
    return "spans: expected cells that cover empty ones";
  if (
    !maybe(
      value.more,
      (more) =>
        Array.isArray(more) &&
        more.every((one) => isFields(one) && isNumber(one.page) && numbers(one.box, 4)),
    )
  )
    return "more: expected a box on each page";
  return undefined;
}

/** Whether each span is inside the table, covers more than itself, and what it covers is empty and of no other. */
function areSpans(spans: unknown, printed: readonly (readonly string[])[]): boolean {
  if (!Array.isArray(spans)) return false;
  const taken = new Set<string>();
  return spans.every((span) => {
    if (!isFields(span)) return false;
    const sides = [span.row, span.column, span.rows, span.columns];
    if (!sides.every((side) => Number.isInteger(side) && (side as number) >= 0)) return false;
    const [row, column, rows, columns] = sides as [number, number, number, number];
    if (row + rows > printed.length || column + columns > (printed[0]?.length ?? 0)) return false;
    if (rows * columns < 2) return false;
    for (let down = 0; down < rows; down++)
      for (let across = 0; across < columns; across++) {
        const at = `${row + down}.${column + across}`;
        if (taken.has(at)) return false;
        taken.add(at);
        if (down + across > 0 && printed[row + down]?.[column + across] !== "") return false;
      }
    return true;
  });
}

/** The cells with the words of each group in every column of it, and the name of several rows in each: what a CSV can say. */
function spreadCells(file: TableFile): string[][] {
  const cells = tableCells(file);
  for (const { row, column, rows, columns } of file.spans ?? []) {
    const text = cells[row]?.[column] ?? "";
    // A line of words among the rows is said once: it is no value of the columns.
    const across = row < file.headRows ? columns : 1;
    for (let down = 0; down < rows; down++)
      for (let along = 0; along < across; along++) {
        const own = cells[row + down];
        // A head over several rows is one head.
        if (own !== undefined && (down === 0 || row >= file.headRows)) own[column + along] = text;
      }
  }
  return cells;
}

/** The cells with what a person changed. */
export function tableCells({ printed, changed }: TableFile): string[][] {
  const cells = printed.map((row) => [...row]);
  for (const { row, column, value } of changed) {
    const own = cells[row];
    if (own !== undefined) own[column] = value;
  }
  return cells;
}

/** What a comma is in the numbers of a table. */
export type Comma = "group" | "decimal" | "unknown";

/** What the numbers of a table show of their comma: "1,234,567" or a point beside it, against "0,25". */
export function commaOf(cells: readonly string[]): Comma {
  const numbers = cells
    .map((text) => text.trim())
    .filter((text) => /^[^\p{L}]*\d[^\p{L}]*$/u.test(text));
  if (numbers.some((text) => /\d,\d{3},\d{3}/.test(text) || /\d,\d{3}\.\d/.test(text)))
    return "group";
  if (numbers.some((text) => /(?:^|\D)0,\d|\d,(?:\d{1,2}|\d{4,})(?!\d)/.test(text)))
    return "decimal";
  return numbers.some((text) => /\d\.\d/.test(text)) ? "group" : "unknown";
}

const SPACES = /[ \u00a0\u2009\u202f]/g;
/**
 * A cell as a program reads it: "−4.1 × 10^3" is `-4.1e3` and "167 700" is `167700`. What is not a plain number (a range, a
 * value with its uncertainty or with the mark of a note) stays as it is printed, and so does "1,500" when nothing in the table
 * says what its comma is.
 */
export function plainNumber(text: string, comma: Comma): string {
  const told =
    /^([+\-−–]?)\s*([\d.,\u0020\u00a0\u2009\u202f]*\d)(?:[eE]([+\-−]?\d+))?(?:\s*[×·⋅xX]\s*10\s*\^?\s*([+\-−–]?\d+))?$/.exec(
      text.trim(),
    );
  const power = /^10\s*\^\s*([+\-−–]?\d+)$/.exec(text.trim());
  const signed = (one: string) => one.replace(/[−–]/, "-");
  if (power !== null) return `1e${signed(power[1] ?? "")}`;
  if (told === null) return text;
  const [, sign = "", body = "", e, exponent] = told;
  if (e !== undefined && exponent !== undefined) return text;
  let digits = body.trim();
  if (/[ \u00a0\u2009\u202f]/.test(digits)) {
    if (!/^\d{1,3}(?:[ \u00a0\u2009\u202f]\d{3})+(?:[.,]\d+)?$/.test(digits)) return text;
    digits = digits.replace(SPACES, "");
  }
  if (digits.includes(",")) {
    if (comma === "unknown") return text;
    if (comma === "group") {
      if (!/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(digits)) return text;
      digits = digits.replaceAll(",", "");
    } else {
      if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d+$/.test(digits)) return text;
      digits = digits.replaceAll(".", "").replace(",", ".");
    }
  }
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(digits)) return text;
  const by = exponent ?? e;
  return `${signed(sign)}${digits}${by === undefined ? "" : `e${signed(by)}`}`;
}

/** The table as a CSV: one line of heads, the rows of a head over several joined, and the numbers as programs read them. */
export function tableCsv(file: TableFile): string {
  const cells = spreadCells(file);
  const comma = commaOf(cells.flat());
  const heads = cells.slice(0, file.headRows);
  const rows = cells.slice(file.headRows).map((row) => row.map((text) => plainNumber(text, comma)));
  const head = (cells[0] ?? []).map((_, at) =>
    heads
      .map((row) => row[at]?.trim() ?? "")
      .filter(Boolean)
      .join(" "),
  );
  return `${[...(heads.length === 0 ? [] : [head]), ...rows].map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

/** The table a file says, or nothing when it is not one. */
export function parseTable(text: string): TableFile | undefined {
  try {
    const value = JSON.parse(text) as unknown;
    return tableProblem(value) === undefined ? (value as TableFile) : undefined;
  } catch {
    return undefined;
  }
}

/** The table as it is kept, a row on each line. */
export function serializeTable(file: TableFile): string {
  const { printed, ...rest } = file;
  const rows = printed.map((row) => `    ${JSON.stringify(row)}`).join(",\n");
  return `${JSON.stringify(rest, null, 2).slice(0, -2)},\n  "printed": [\n${rows}\n  ]\n}\n`;
}
