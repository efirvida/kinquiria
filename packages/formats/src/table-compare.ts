/** What changed from one version of a table to the next, cell by cell. Pure: it is given the records of both, header first. */
import { describeColumns } from "./csv.js";

export interface ComparedCell {
  readonly text: string;
  /** What the older table has in its place, when it is not the same value. */
  readonly was?: string;
}
export interface ComparedRow {
  readonly cells: readonly ComparedCell[];
  /** Only the newer table has the row, or only the older one. */
  readonly only?: "newer" | "older";
}
export interface ComparedTable {
  readonly rows: readonly ComparedRow[];
  /** The values both tables have, and how many of them are not the same. */
  readonly values: number;
  readonly changed: number;
}

type Records = readonly (readonly string[])[];

/** The columns that hold numbers, header first in `records`: they are drawn to the right. */
export function numberColumns(records: Records): boolean[] {
  const [header = [], ...rows] = records;
  return describeColumns(header, rows).map(({ kind }) => kind === "int" || kind === "float");
}

const sameValue = (a: string, b: string): boolean => {
  const [one, other] = [a.trim(), b.trim()];
  return one === other || (one !== "" && other !== "" && Number(one) === Number(other));
};

/**
 * The rows are matched by their first column when it names each row once in both tables, and by their order when both have
 * as many. `undefined` when the columns are not the same or the rows cannot be matched: nothing says then what a value was.
 */
export function compareTables(older: Records, newer: Records): ComparedTable | undefined {
  const [before = [], ...old] = older;
  const [header = [], ...now] = newer;
  if (header.length === 0 || header.length !== before.length) return undefined;
  if (!header.every((name, at) => name.trim() === before[at]?.trim())) return undefined;
  const width = header.length;
  const keys = (rows: Records) => rows.map((row) => (row[0] ?? "").trim());
  const [oldKeys, nowKeys] = [keys(old), keys(now)];
  const once = (all: readonly string[]) => !all.includes("") && new Set(all).size === all.length;
  const named =
    width > 1 && once(oldKeys) && once(nowKeys) && nowKeys.some((key) => oldKeys.includes(key));
  if (!named && old.length !== now.length) return undefined;

  const from = named ? 1 : 0;
  let values = 0;
  let changed = 0;
  const only = (row: readonly string[], where: "newer" | "older"): ComparedRow => ({
    only: where,
    cells: header.map((_, at) => ({ text: row[at] ?? "" })),
  });
  const rows = now.map((row, index): ComparedRow => {
    const was = old[named ? oldKeys.indexOf(nowKeys[index] as string) : index];
    if (was === undefined) return only(row, "newer");
    return {
      cells: header.map((_, at) => {
        const text = row[at] ?? "";
        if (at < from) return { text };
        values += 1;
        const earlier = was[at] ?? "";
        if (sameValue(earlier, text)) return { text };
        changed += 1;
        return { text, was: earlier };
      }),
    };
  });
  if (named)
    old.forEach((row, index) => {
      if (nowKeys.includes(oldKeys[index] as string)) return;
      // A row that is gone stays where it was: after the one that came before it.
      const above =
        index === 0
          ? -1
          : rows.findIndex(({ cells }) => cells[0]?.text.trim() === oldKeys[index - 1]);
      rows.splice(index === 0 ? 0 : above + 1, 0, only(row, "older"));
    });
  return { rows, values, changed };
}
