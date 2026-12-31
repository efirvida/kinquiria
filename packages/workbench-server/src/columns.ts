/**
 * What each column of a table is, and its unit, in words of the person (ADR-0097). One file of the project, so that the table
 * itself does not change and one that is kept as it came can be described too. A column is known by its name.
 */
import { readFileSync } from "node:fs";
import { layoutPath } from "@kinquiria/core";
import { CHART_SUFFIX, chartColumns, parseChart } from "@kinquiria/formats";
import { createByPath } from "./by-path.js";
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
const MOST_WORDS = 400;
const MOST_UNIT = 40;

const isTable = (value: unknown): boolean =>
  isRecord(value) &&
  Object.values(value).every(
    (one) =>
      isRecord(one) &&
      [one.what, one.unit].every((said) => said === undefined || typeof said === "string"),
  );
const sorted = <T>(entries: Iterable<readonly [string, T]>): Record<string, T> =>
  Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : 1)));

export type Columns = ReturnType<typeof createColumns>;
export function createColumns(options: {
  readonly projectDir: string;
  readonly changed: (path: string) => void;
}) {
  const { projectDir } = options;
  const tables = createByPath<OfTable>({
    file: () => layoutPath(projectDir, "columns"),
    under: "tables",
    written: { format: 1 },
    isOne: isTable,
    damaged: () => refusal("rejected", "The file that says what the columns are cannot be read."),
  });

  /** What the axes of its chart say of the table that was read from one. It is not written down, so it changes with them. */
  const fromChart = (path: string): ReadonlyMap<string, Said> => {
    if (!/\.csv$/i.test(path)) return new Map();
    let text: string;
    try {
      const beside = confineToProject(projectDir, path.slice(0, -4) + CHART_SUFFIX, "read");
      text = readFileSync(beside.target, "utf8");
    } catch {
      return new Map();
    }
    const chart = parseChart(text);
    if ("problem" in chart || chart.table === undefined) return new Map();
    return new Map(chartColumns(chart).map(({ name, ...said }) => [name, said]));
  };
  const own = (path: string): ReadonlyMap<string, Said> =>
    new Map(Object.entries(tables.of(path) ?? {}));
  const of = (path: string): ReadonlyMap<string, Said> =>
    new Map([...fromChart(path), ...own(path)]);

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
      const next = new Map(own(rel));
      const chart = fromChart(rel);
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
        const same =
          what === (chart.get(name)?.what ?? "") && unit === (chart.get(name)?.unit ?? "");
        if (same || (what === "" && unit === "")) next.delete(name);
        else next.set(name, { ...(what && { what }), ...(unit && { unit }) });
      }
      const { [rel]: _, ...others } = tables.all();
      tables.write(next.size === 0 ? others : { ...others, [rel]: sorted(next) });
      options.changed(rel);
    },
    moved: tables.moved,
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
