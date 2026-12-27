/**
 * `<name>.table.json` (ADR-0004, amendment of 2026-12-24): a table of a document as it is printed, beside the values a person
 * corrected and the CSV that is made of them. The CSV writes numbers as programs read them; how they are printed is here.
 */
import { csvCell } from "./csv.js";
import {
  isFields,
  isNumber,
  maybe,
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
  return undefined;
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
  const cells = tableCells(file);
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
