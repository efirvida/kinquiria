/**
 * What each column of a table is, and its unit, in words of the person (ADR-0097). One file of the project, so that the table
 * itself does not change and one that is kept as it came can be described too. A column is known by its name.
 */
import { readFileSync } from "node:fs";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { isRecord } from "./common-schemas.js";
import { InvalidParams, refusal } from "./errors.js";
import type { Methods } from "./methods.js";
import { confineToProject } from "./project-path.js";

/** What was said of one column. */
export interface Said {
  readonly what?: string;
  readonly unit?: string;
}
type OfTable = Readonly<Record<string, Said>>;
type Tables = Readonly<Record<string, OfTable>>;
const MOST_WORDS = 400;
const MOST_UNIT = 40;

const isTables = (value: unknown): value is Tables =>
  isRecord(value) &&
  Object.values(value).every(
    (table) =>
      isRecord(table) &&
      Object.values(table).every(
        (one) =>
          isRecord(one) &&
          [one.what, one.unit].every((said) => said === undefined || typeof said === "string"),
      ),
  );
const sorted = <T>(entries: Iterable<readonly [string, T]>): Record<string, T> =>
  Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : 1)));

export type Columns = ReturnType<typeof createColumns>;
export function createColumns(options: {
  readonly projectDir: string;
  readonly changed: (path: string) => void;
}) {
  const { projectDir } = options;
  const file = () => layoutPath(projectDir, "columns");

  function load(): Tables {
    let text: string;
    try {
      text = readFileSync(file(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = undefined;
    }
    // Damaged, it is not read as "nothing was said": what is written over cannot be brought back.
    if (!isRecord(value) || !isTables(value.tables))
      throw refusal("rejected", "The file that says what the columns are cannot be read.");
    return value.tables;
  }
  const store = (tables: Tables) =>
    writeWhole(file(), jsonText({ format: 1, tables: sorted(Object.entries(tables)) }));

  const of = (path: string): ReadonlyMap<string, Said> =>
    new Map(Object.entries(new Map(Object.entries(load())).get(path) ?? {}));

  return {
    of,
    read: ({ path }: Methods["columns.read"]["params"]): Methods["columns.read"]["result"] => ({
      columns: [...of(confineToProject(projectDir, path, "read").rel)].map(([name, said]) => ({
        name,
        ...said,
      })),
    }),
    save({ path, columns }: Methods["columns.save"]["params"]): void {
      const { rel } = confineToProject(projectDir, path, "read");
      const next = new Map(of(rel));
      for (const column of columns) {
        const name = column.name.trim();
        const [what, unit] = [column.what, column.unit].map((one) =>
          one.replace(/\s+/g, " ").trim(),
        ) as [string, string];
        if (what.length > MOST_WORDS || unit.length > MOST_UNIT)
          throw new InvalidParams(
            `params.columns: at most ${MOST_WORDS} characters for what it is and ${MOST_UNIT} for the unit`,
          );
        if (name === "") throw new InvalidParams("params.columns: a column with no name");
        if (what === "" && unit === "") next.delete(name);
        else next.set(name, { ...(what && { what }), ...(unit && { unit }) });
      }
      const { [rel]: _, ...others } = load();
      store(next.size === 0 ? others : { ...others, [rel]: sorted(next) });
      options.changed(rel);
    },
    /** The file took another name, or its folder did. */
    moved(from: string, to: string): void {
      const tables = Object.entries(load());
      const next = tables.map(([path, one]): [string, OfTable] => [
        path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path,
        one,
      ]);
      if (next.some(([path], at) => path !== tables[at]?.[0])) store(Object.fromEntries(next));
    },
  };
}

/** A table that goes out, with what was said of the columns it has now. */
export interface DescribedTable {
  /** In the order of the table. */
  readonly columns: readonly (Said & { readonly name: string })[];
  readonly delimiter: string;
}

/**
 * What a program reads of a table beside it: the W3C's metadata for tabular data, whose place is the name of the table and
 * `-metadata.json`.
 */
export const tableMetadata = (
  name: string,
  { columns, delimiter }: DescribedTable,
  language: string,
) => ({
  "@context": ["http://www.w3.org/ns/csvw", { "@language": language }],
  url: encodeURIComponent(name),
  ...(delimiter === "," ? {} : { dialect: { delimiter } }),
  tableSchema: {
    columns: columns.map((one) => ({
      titles: one.name,
      ...(one.what === undefined ? {} : { "dc:description": one.what }),
      ...(one.unit === undefined ? {} : { "schema:unitText": one.unit }),
    })),
  },
});
