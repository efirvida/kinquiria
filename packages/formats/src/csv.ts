/**
 * A small RFC 4180 reader and a per-column summary, for the Files view's table. The reader is
 * forgiving where real exports are not clean: a lone CR ends a record, a BOM is dropped, an
 * unterminated quote takes the rest of the input, and blank lines are skipped.
 */
import { parseCsvDocument } from "./csv-document.js";

export type NumberSummary = {
  type: "number";
  count: number;
  missing: number;
  min: number;
  max: number;
  mean: number;
  median: number;
};
export type TextSummary = {
  type: "text";
  count: number;
  missing: number;
  distinct: number;
  top: [string, number][];
};
export type ColumnSummary = NumberSummary | TextSummary;

const TOP_VALUES = 5;
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

export function parseCsv(input: string, delimiter = ","): string[][] {
  return parseCsvDocument(input, delimiter).records.map((record) =>
    record.cells.map((cell) => cell.value),
  );
}

const median = (sorted: readonly number[]): number => {
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

/** `count` is the cells that have a value, `missing` the empty or absent ones: they add up to the row count. */
export function summarizeColumns(
  columns: readonly string[],
  rows: readonly (readonly string[])[],
): ColumnSummary[] {
  return columns.map((_, index) => {
    const present: string[] = [];
    for (const row of rows) {
      const value = (row[index] ?? "").trim();
      if (value !== "") present.push(value);
    }
    const missing = rows.length - present.length;
    if (present.length > 0 && present.every((value) => NUMBER.test(value))) {
      const numbers = present.map(Number).sort((a, b) => a - b);
      const sum = numbers.reduce((total, n) => total + n, 0);
      return {
        type: "number",
        count: numbers.length,
        missing,
        min: numbers[0] as number,
        max: numbers[numbers.length - 1] as number,
        mean: sum / numbers.length,
        median: median(numbers),
      };
    }
    const tally = new Map<string, number>();
    for (const value of present) tally.set(value, (tally.get(value) ?? 0) + 1);
    const top = [...tally]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .slice(0, TOP_VALUES);
    return { type: "text", count: present.length, missing, distinct: tally.size, top };
  });
}
