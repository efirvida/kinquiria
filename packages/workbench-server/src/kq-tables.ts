/**
 * Tables from kept notebook artifacts (ADR-0068 decision 5; M4d of Phase M). A `table` reference names a kept CSV
 * (`artifacts/<name>.csv`, with `<file>.artifact.json` beside it) and the hash the file had when it was kept. The build
 * checks the file against that hash as for figures, reads it with `parseCsv` of `@kinquiria/formats`, and writes a
 * `tabular` into `kq-generated/tables/<id>.tex`, which the macro's definition inputs.
 *
 * What the record leaves open, decided here (ADR-0068, "Not decided"):
 *  - The first record is the header, with `\hline` under it and no other rule: plain LaTeX, no `booktabs`.
 *  - A column is right-aligned when `describeColumns` of `@kinquiria/formats` calls it `int` or `float`: every
 *    non-empty cell below the header is a number (`[+-]digits[.digits][e[+-]digits]`) and there is at least one. A blank
 *    cell does not make a column text; an all-empty column is text. Every other column is left-aligned.
 *  - Limits: MAX_TABLE_ROWS rows below the header and MAX_TABLE_COLUMNS columns. A `tabular` cannot break across pages,
 *    so a table taller than a page runs off it. Measured with pdflatex, the `article` class at 10 pt, on A4, in a `table`
 *    float with a caption: 40 rows below the header build with no warning; 44 give a box warning, 50 print into the
 *    bottom margin, 100 run off the page. 12 columns is a guess at what a text width holds: a wide cell can overflow
 *    sooner, and the person wraps the table as they like (`\small`, `table*`, `\resizebox`). A table over a limit is
 *    refused with the mark and the reason, never cut short.
 *  - A short row is padded with empty cells; the number of columns is the widest row's.
 *
 * "Never from drifted bytes" (`packages/writing`, `writing.ts:5-7`): a file that is not what was kept is not read.
 */
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { Reference } from "@kinquiria/core";
import { describeColumns, parseCsv } from "@kinquiria/formats";
import { GENERATED_FOLDER } from "./citations-scan.js";
import { fromWords, readKept } from "./kq-artifacts.js";
import { KQ_MARK, type Resolution, type Resolvers, texEscape } from "./kq-preprocess.js";

/** Rows below the header. */
export const MAX_TABLE_ROWS = 40;
export const MAX_TABLE_COLUMNS = 12;
const MAX_BYTES = 8 * 1024 * 1024;

/** The `tabular` for the records of a CSV, header first. `undefined` when there is no record. */
export function tabularOf(records: readonly (readonly string[])[]): string | undefined {
  const [header, ...rows] = records;
  if (header === undefined) return undefined;
  const width = Math.max(...records.map((record) => record.length));
  const pad = (record: readonly string[]) =>
    Array.from({ length: width }, (_, at) => texEscape(record[at] ?? ""));
  const line = (record: readonly string[]) => `${pad(record).join(" & ")} \\\\`;
  const spec = describeColumns(
    Array.from({ length: width }, () => ""),
    rows,
  )
    .map((column) => (column.kind === "int" || column.kind === "float" ? "r" : "l"))
    .join("");
  return [
    `\\begin{tabular}{${spec}}`,
    line(header),
    "\\hline",
    ...rows.map(line),
    // The % keeps the file's last line break from becoming a space after the table.
    "\\end{tabular}%",
  ].join("\n");
}

interface TableRefusal {
  readonly ok: false;
  readonly reason: string;
  readonly code: "unsupported" | "missing" | "too_large" | "changed";
}

/** The records of a table's kept file, header first, when it is a CSV and still what was kept. */
export async function readTable(
  projectDir: string,
  anchor: { readonly artifact: string; readonly hash: string },
): Promise<{ readonly ok: true; readonly records: ReturnType<typeof parseCsv> } | TableRefusal> {
  const extension = extname(anchor.artifact).toLowerCase();
  if (extension !== ".csv")
    return {
      ok: false,
      code: "unsupported",
      reason: `a ${extension === "" ? "file with no extension" : extension} file cannot be included as a table`,
    };
  const kept = await readKept(projectDir, anchor.artifact, anchor.hash, MAX_BYTES);
  if (!kept.ok) return kept;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(kept.bytes);
  } catch {
    return { ok: false, code: "unsupported", reason: "the file is not UTF-8 text" };
  }
  const records = parseCsv(text);
  if (records.length === 0)
    return { ok: false, code: "unsupported", reason: "the table has no rows" };
  return { ok: true, records };
}

/**
 * The one check of a table's kept file, made by the build and by the picker that lists the tables: a CSV, as it was kept,
 * UTF-8, with rows, within the limits. `rows` and `columns` are known whenever the file was read.
 */
export async function checkTable(
  projectDir: string,
  anchor: { readonly artifact: string; readonly hash: string },
): Promise<
  | {
      readonly ok: true;
      readonly records: ReturnType<typeof parseCsv>;
      readonly rows: number;
      readonly columns: number;
    }
  | (TableRefusal & { readonly rows?: number; readonly columns?: number })
> {
  const read = await readTable(projectDir, anchor);
  if (!read.ok) return read;
  const { records } = read;
  const rows = records.length - 1;
  const columns = Math.max(...records.map((record) => record.length));
  if (rows > MAX_TABLE_ROWS)
    return {
      ok: false,
      code: "too_large",
      rows,
      columns,
      reason: `the table has ${rows} rows below the header and the limit is ${MAX_TABLE_ROWS}: it is not truncated, so it is not shown`,
    };
  if (columns > MAX_TABLE_COLUMNS)
    return {
      ok: false,
      code: "too_large",
      rows,
      columns,
      reason: `the table has ${columns} columns and the limit is ${MAX_TABLE_COLUMNS}: it is not truncated, so it is not shown`,
    };
  return { ok: true, records, rows, columns };
}

export function tableResolvers(projectDir: string, folder: string): Resolvers {
  return {
    async table(reference: Reference & { type: "table" }, id: string): Promise<Resolution> {
      const { artifact } = reference.anchor;
      const checked = await checkTable(projectDir, reference.anchor);
      if (!checked.ok) return { ok: false, reason: checked.reason };
      const { records } = checked;
      const path = `${GENERATED_FOLDER}/tables/${id}.tex`;
      // A file of that name that is not ours (no mark on its first line) is the person's: never written over.
      const held = await readFile(join(folder, path), "utf8").then(
        (content) => content,
        () => undefined,
      );
      if (held !== undefined && held.split(/\r?\n/, 1)[0] !== KQ_MARK)
        return {
          ok: false,
          reason: `a file the application did not generate is in the way (${path})`,
        };
      const comment = `${id}: ${artifact}${fromWords(reference.anchor)}`;
      const tabular = tabularOf(records) as string;
      return {
        ok: true,
        comment,
        body: `\\input{${path}}`,
        files: [{ path, bytes: `${KQ_MARK}\n% ${comment.replace(/[\r\n]+/g, " ")}\n${tabular}\n` }],
      };
    },
  };
}
