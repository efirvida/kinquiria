/** A small library of EndNote for the tests: the tables of version 21, with the columns that are read, and what surrounds them. */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { writeZip } from "./zip-file.js";

export interface EndnoteItem {
  readonly type?: number;
  readonly trashed?: boolean;
  /** As EndNote writes it, `internal-pdf://…`; `file` is what the PDF has, and without it the PDF is not there. */
  readonly pdf?: { readonly address: string; readonly file?: string };
  readonly fields: Readonly<Record<string, string>>;
}
const COLUMNS = [
  "author",
  "year",
  "title",
  "pages",
  "secondary_title",
  "alternate_title",
  "volume",
  "number",
  "publisher",
  "keywords",
  "abstract",
  "url",
  "isbn",
  "electronic_resource_number",
  "language",
  "research_notes",
];

function database(path: string, items: readonly EndnoteItem[]): void {
  const db = new DatabaseSync(path);
  db.exec(
    `CREATE TABLE refs(id INTEGER PRIMARY KEY, trash_state INTEGER NOT NULL DEFAULT 0, reference_type INTEGER NOT NULL DEFAULT 0, ${COLUMNS.map((name) => `${name} TEXT NOT NULL DEFAULT ""`).join(", ")});
     CREATE TABLE file_res(refs_id INTEGER NOT NULL, file_path TEXT NOT NULL, file_type INTEGER NOT NULL, file_pos INTEGER NOT NULL)`,
  );
  items.forEach((item, index) => {
    const names = Object.keys(item.fields);
    db.prepare(
      `INSERT INTO refs(id, trash_state, reference_type${names.map((name) => `, ${name}`).join("")}) VALUES (?, ?, ?${", ?".repeat(names.length)})`,
    ).run(index + 1, item.trashed ? 1 : 0, item.type ?? 0, ...Object.values(item.fields));
    if (item.pdf !== undefined)
      db.prepare("INSERT INTO file_res VALUES (?, ?, 1, 0)").run(index + 1, item.pdf.address);
  });
  db.close();
}

/** Makes `<name>.enl` with its `.Data` in a folder, and gives the path of the library. */
export async function makeEndnote(
  folder: string,
  name: string,
  items: readonly EndnoteItem[],
): Promise<string> {
  const data = join(folder, `${name}.Data`);
  await mkdir(join(data, "sdb"), { recursive: true });
  await mkdir(join(data, "PDF"), { recursive: true });
  database(join(data, "sdb", "sdb.eni"), items);
  // On some computers the file beside it is a database with none of the references.
  const stub = new DatabaseSync(join(folder, `${name}.enl`));
  stub.exec("CREATE TABLE enl_refs(id INTEGER PRIMARY KEY)");
  stub.close();
  for (const { pdf } of items) {
    if (pdf?.file === undefined) continue;
    const path = join(data, "PDF", pdf.address.replace("internal-pdf://", ""));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, pdf.file);
  }
  return join(folder, `${name}.enl`);
}

/** The same library in one file. */
export async function packEndnote(library: string, items: readonly EndnoteItem[]): Promise<string> {
  const target = library.replace(/\.enl$/, ".enlx");
  const pdfs = items.flatMap(({ pdf }) =>
    pdf?.file === undefined ? [] : [`PDF/${pdf.address.replace("internal-pdf://", "")}`],
  );
  await writeZip(target, library.replace(/\.enl$/, ".Data"), ["sdb/sdb.eni", ...pdfs], {
    inside: ".",
    at: new Date("2026-01-01T00:00:00Z"),
  });
  return target;
}
