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

export type ColumnKind = "int" | "float" | "category" | "text" | "date" | "empty";

/** What the column summary draws for a column besides `summarizeColumns`: its kind, how many values differ, its spread, its extremes. */
export interface ColumnProfile {
  readonly kind: ColumnKind;
  /** How many different values the present cells have. */
  readonly unique: number;
  /** The spread: a histogram of 1 to 10 equal bins (numbers, dates), or one count per category, most frequent first. Empty for text and empty columns. */
  readonly bars: readonly number[];
  /** The category of each bar, for a category column. */
  readonly labels: readonly string[];
  /** The smallest and the largest present cell as written: by value for numbers, by character code for the rest. */
  readonly min: string;
  readonly max: string;
}

const INTEGER = /^[+-]?\d+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const BINS = 10;
const CATEGORIES = 8;

/** Equal-width bins over `values`, as counts; a column whose values are all equal is one bin. */
function histogram(values: readonly number[], low: number, high: number, bins: number): number[] {
  if (low === high) return [values.length];
  const counts = new Array<number>(bins).fill(0);
  for (const value of values) {
    const at = Math.min(bins - 1, Math.floor(((value - low) / (high - low)) * bins));
    counts[at] = (counts[at] as number) + 1;
  }
  return counts;
}

/**
 * The kind, spread and extremes of every column, from the rows alone (a table of 50 000 rows is one pass per column).
 * A kind is a hint for the person: nothing is re-formatted by it.
 */
export function describeColumns(
  columns: readonly string[],
  rows: readonly (readonly string[])[],
): ColumnProfile[] {
  return columns.map((_, index) => {
    const present: string[] = [];
    for (const row of rows) {
      const value = (row[index] ?? "").trim();
      if (value !== "") present.push(value);
    }
    if (present.length === 0)
      return { kind: "empty", unique: 0, bars: [], labels: [], min: "", max: "" };
    const tally = new Map<string, number>();
    for (const value of present) tally.set(value, (tally.get(value) ?? 0) + 1);
    const unique = tally.size;

    if (present.every((value) => NUMBER.test(value))) {
      let low = present[0] as string;
      let high = low;
      for (const value of present) {
        if (Number(value) < Number(low)) low = value;
        if (Number(value) > Number(high)) high = value;
      }
      const numbers = present.map(Number);
      return {
        kind: present.every((value) => INTEGER.test(value)) ? "int" : "float",
        unique,
        bars: histogram(numbers, Number(low), Number(high), Math.min(BINS, unique)),
        labels: [],
        min: low,
        max: high,
      };
    }
    const sorted = [...tally.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const min = sorted[0] as string;
    const max = sorted[sorted.length - 1] as string;
    if (present.every((value) => ISO_DATE.test(value))) {
      const times = present.map((value) => Date.parse(value));
      if (times.every((time) => !Number.isNaN(time))) {
        const low = Math.min(...times);
        const high = Math.max(...times);
        return {
          kind: "date",
          unique,
          bars: histogram(times, low, high, Math.min(BINS, unique)),
          labels: [],
          min,
          max,
        };
      }
    }
    if (unique <= CATEGORIES && unique * 2 <= present.length) {
      const top = [...tally].sort(
        (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
      );
      return {
        kind: "category",
        unique,
        bars: top.map(([, count]) => count),
        labels: top.map(([value]) => value),
        min,
        max,
      };
    }
    return { kind: "text", unique, bars: [], labels: [], min, max };
  });
}
