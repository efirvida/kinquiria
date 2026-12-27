/**
 * One number of a table the person kept, to put in the text (ADR-0084 decision 7): what it is, what the text prints of it, and
 * what happened to its table since. The cell is always read here, from the kept file and against its hash: the window says which
 * cell, never what is in it.
 */

import type { Reference } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { besideOf, decimalsOf, isTableNumber, withDecimals } from "@kinquiria/formats";
import type { OwnValue } from "@kinquiria/ledger";
import type { Citable } from "./bibliography.js";
import { InvalidParams, MethodError, refusal } from "./errors.js";
import { readKept } from "./kq-artifacts.js";
import { readTable } from "./kq-tables.js";
import type { Methods } from "./methods.js";
import {
  figureOf,
  type KeptResults,
  newerResult,
  type OwnResult,
  oldData,
  ownResult,
} from "./own-results.js";
import { listReferences } from "./reference-index.js";

type Records = readonly (readonly string[])[];
type CellAsked = Methods["manuscript.value.look"]["params"];
type Listed = Extract<Methods["manuscript.references"]["result"], { type: "value" }>["values"];

/** What a table read from a figure calls the column that says how sure the one before it is (`chartPaperCsv`). */
const UNSURE = "±";
const BESIDE = ["unit", "uncertainty", "spread", "low", "high", "level", "n"] as const;
const MAX_LABEL = 120;

/**
 * What a row is called: the words of its first columns, as many as it takes to tell it from the others. Columns of words come
 * before those of numbers, and the numbering a data frame gives its rows says nothing.
 */
export function rowName([header = [], ...rows]: Records, at: number, column: number): string {
  const cell = (row: number, of: number) => (rows[row]?.[of] ?? "").trim();
  const width = Math.max(header.length, ...rows.map((row) => row.length));
  const columns = Array.from({ length: width }, (_, of) => of).filter(
    (of) =>
      of !== column &&
      header[of]?.trim() !== UNSURE &&
      !((header[of] ?? "").trim() === "" && rows.every((_, row) => cell(row, of) === `${row}`)),
  );
  const words = columns.filter((of) => rows.some((_, row) => !isTableNumber(cell(row, of) || "0")));
  const numbers = columns.filter((of) => of < column && !words.includes(of));
  const naming = [...words, ...numbers].filter((of) => cell(at, of) !== "");
  let alike = rows.map((_, row) => row);
  const said: string[] = [];
  for (const of of naming) {
    said.push(cell(at, of));
    alike = alike.filter((row) => cell(row, of) === cell(at, of));
    if (alike.length === 1) return said.join(", ").slice(0, MAX_LABEL);
  }
  return (said[0] ?? "").slice(0, MAX_LABEL);
}

const columnName = ([header = []]: Records, column: number): string =>
  (header[column] ?? "").trim().slice(0, MAX_LABEL);

/** The place that is called the same, the one it had before when several are. */
const sameName = (names: readonly string[], name: string, before: number): number | undefined => {
  if (name !== "" && names[before] === name) return before;
  const found = names.flatMap((one, at) => (one === name && name !== "" ? [at] : []));
  return found.length === 1 ? found[0] : undefined;
};

/** The cell of a table kept again that stands for one of the table before it; `undefined` when it cannot be told. */
function sameCell(value: OwnValue, now: Records, before: Records | undefined): string | undefined {
  // A place says which cell it is only while the table keeps its shape.
  const [head = []] = now;
  const alike = before?.length === now.length && before[0]?.length === head.length;
  const columns = head.map((_, at) => columnName(now, at));
  const column =
    sameName(columns, value.column, value.columnAt - 1) ?? (alike ? value.columnAt - 1 : undefined);
  if (column === undefined) return undefined;
  const rows = now.slice(1).map((_, at) => rowName(now, at, column));
  const row = sameName(rows, value.row, value.rowAt - 1) ?? (alike ? value.rowAt - 1 : undefined);
  const cell = row === undefined ? undefined : now[row + 1]?.[column]?.trim();
  return cell !== undefined && isTableNumber(cell) ? cell : undefined;
}

/** The number a person pointed at, as the ledger would admit it, and the result it is of. */
export async function ownValue(
  projectDir: string,
  { result: id, row, column, decimals }: CellAsked,
  /** What the person said of the columns of a table of the project. */
  saidOfColumns: (path: string) => ReadonlyMap<string, { readonly unit?: string }>,
): Promise<{ readonly result: OwnResult; readonly value: OwnValue }> {
  for (const [name, at] of Object.entries({ row, column, decimals }))
    if (at !== undefined && at < 0) throw new InvalidParams(`params.${name}: must not be negative`);
  const result = ownResult(projectDir, id);
  if (result?.type !== "table") throw refusal("rejected", "that is not a table the project keeps");
  const { title, file, byteHash, from, estimate, source } = result;
  const read = await readTable(projectDir, { artifact: file, hash: byteHash });
  if (!read.ok) throw new MethodError("rejected", `${title}: ${read.reason}`);
  const { records } = read;
  const exact = (records[row + 1]?.[column] ?? "").trim();
  if (!isTableNumber(exact)) throw refusal("rejected", "that cell does not hold a number");
  const value = decimals === undefined ? exact : withDecimals(exact, decimals);
  // What the person wrote of the column goes before what its name says.
  const { unit = undefined } = saidOfColumns(file).get((records[0]?.[column] ?? "").trim()) ?? {};
  const beside = {
    ...besideOf(records, row, column, decimals),
    ...(unit === undefined ? {} : { unit }),
  };
  const names = { row: rowName(records, row, column), column: columnName(records, column) };
  // What the table says beside it is part of what the number is; one that says nothing keeps the name it always had.
  const { uncertainty = "", spread, ...more } = beside;
  const what = JSON.stringify([
    ...[id, byteHash, row, column, value, uncertainty],
    ...(Object.keys(more).length === 0 && (spread ?? "±") === "±" ? [] : [spread ?? "", more]),
  ]);
  return {
    result,
    value: {
      id: `V-${contentHash(what).slice("sha256:".length, "sha256:".length + 8)}`,
      title: [names.column, names.row].filter(Boolean).join(" · ") || value,
      type: "value",
      value,
      exact,
      ...names,
      rowAt: row + 1,
      columnAt: column + 1,
      result: id,
      resultTitle: title,
      file,
      byteHash,
      ...(from === undefined ? {} : { from }),
      ...(estimate === undefined ? {} : { estimate }),
      ...beside,
      ...(source === undefined ? {} : { source }),
    },
  };
}

/** What the window and the text need of a number: its name, what is printed, and the words that credit an estimate. */
export async function saidOf(
  projectDir: string,
  value: OwnValue,
  citable: Citable | undefined,
  references: readonly Reference[] = listReferences(projectDir),
): Promise<Methods["manuscript.value.look"]["result"]> {
  const { result, from, estimate } = value;
  const table = references.find((one) => one.id === result);
  const notebook = table?.type === "table" ? table.anchor.notebook : undefined;
  const printed = await figureOf(projectDir, value.file, citable);
  return {
    entity: value.id,
    value: value.value,
    exact: value.exact,
    row: value.row,
    column: value.column,
    rowAt: value.rowAt,
    columnAt: value.columnAt,
    result,
    resultTitle: value.resultTitle,
    file: value.file,
    ...(from === undefined ? {} : { from }),
    ...(estimate === undefined ? {} : { estimate }),
    ...(printed === undefined ? {} : { credit: printed.credit }),
    ...Object.fromEntries(
      BESIDE.flatMap((name) => (value[name] === undefined ? [] : [[name, value[name]]])),
    ),
    ...(notebook === undefined ? {} : { notebook }),
  };
}

type Since = Pick<NonNullable<Listed[number]["own"]>, "state" | "newer" | "oldData">;

/** What happened to the table of an admitted number since (decision 5): its file is the same or not, and a newer one says another number or not. */
export async function sinceThen(
  projectDir: string,
  value: OwnValue,
  results?: KeptResults,
): Promise<Since> {
  const kept = await readKept(projectDir, value.file, value.byteHash, Number.POSITIVE_INFINITY);
  const state = kept.ok ? "kept" : kept.code === "missing" ? "missing" : "changed";
  const newer = newerResult(projectDir, value.file, results);
  if (newer === undefined) {
    const old = oldData(projectDir, value.file, results);
    return { state, ...(old === undefined ? {} : { oldData: [...old.paths] }) };
  }
  const now = await readTable(projectDir, newer);
  if (!now.ok) return { state };
  const before = await readTable(projectDir, { artifact: value.file, hash: value.byteHash });
  const cell = sameCell(value, now.records, before.ok ? before.records : undefined);
  if (cell === undefined) return { state, newer: { title: newer.title } };
  const said = withDecimals(cell, decimalsOf(value.value));
  return said === value.value ? { state } : { state, newer: { title: newer.title, value: said } };
}
