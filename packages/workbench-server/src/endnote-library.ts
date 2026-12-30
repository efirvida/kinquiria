/**
 * What a library of EndNote holds, read from its files and never written. From version 20 on the library is a database of SQLite:
 * the `.enl` itself, or `sdb/sdb.eni` in the `.Data` folder beside it, with the PDFs in `PDF`; an `.enlx` is that folder in one
 * file. The versions before kept it in another form, and for them there is the XML that EndNote exports.
 */
import { copyFile, mkdtemp, open, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MAX_ASSET_BYTES, parseXml, type XmlElement } from "@kinquiria/library";
import { refusal } from "./errors.js";
import { Refused } from "./managed-tool.js";
import { extractZip } from "./managed-tool-archive.js";
import { isPdf } from "./reference-import.js";

/** A reference as EndNote has it, whichever file it was read from. */
export interface EndnoteReference {
  /** Its number in EndNote. */
  readonly id: string;
  /** The type of CSL. */
  readonly type: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly year: string;
  readonly container: string;
  readonly volume: string;
  readonly issue: string;
  readonly pages: string;
  readonly publisher: string;
  readonly abstract: string;
  readonly keywords: readonly string[];
  readonly number: string;
  readonly doi: string;
  readonly url: string;
  readonly language: string;
  /** What the person wrote in "Research Notes". */
  readonly notes: string;
  /** Its first PDF, as a path inside the folder of the PDFs. */
  readonly pdf: string | undefined;
}
export interface EndnoteLibrary {
  readonly name: string;
  readonly references: readonly EndnoteReference[];
  /** The folder of the PDFs, or the file that has them; absent when it is not beside the library. */
  readonly pdfs: { readonly folder: string } | { readonly archive: string } | undefined;
}

/** The types of EndNote that say more than "a document", as CSL names them: by their place in the database, and in the XML. */
const TYPES: readonly (readonly [
  csl: string,
  database: readonly number[],
  xml: readonly number[],
])[] = [
  ["article-journal", [0, 28], [17, 43]],
  ["article-magazine", [8], [19]],
  ["article-newspaper", [5], [23]],
  ["book", [1, 9, 29], [6, 28, 44]],
  ["chapter", [7, 49], [5, 60]],
  ["paper-conference", [3, 33], [10, 47]],
  ["thesis", [2], [32]],
  ["report", [10, 32], [27, 46]],
  ["webpage", [16], [12]],
  ["dataset", [48], [59]],
  ["software", [6], [9]],
  ["patent", [15], [25]],
];
const typeOf = (number: number, from: "database" | "xml"): string =>
  TYPES.find(([, database, xml]) => (from === "xml" ? xml : database).includes(number))?.[0] ??
  "document";

const lines = (text: string): string[] =>
  text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
/** The field of the DOI has whatever was written in it: an address, or the number of the article before it. */
const doiIn = (text: string): string => /10\.\d{4,9}\/\S+/.exec(text)?.[0] ?? "";
/** One keyword on each line; many libraries have them in one line, with semicolons. */
const keywordsIn = (texts: readonly string[]): string[] => [
  ...new Set(
    texts
      .flatMap(lines)
      .flatMap((line) => line.split(";"))
      .map((word) => word.trim())
      .filter((word) => word !== ""),
  ),
];
/** Where an attachment is inside the folder of the PDFs; nothing for what is not a PDF of the library. */
function attached(address: string): string | undefined {
  const path = address.replace(/^internal-pdf:\/\//i, "").replaceAll("\\", "/");
  const parts = path.split("/");
  const inside = !parts.includes("..") && !path.startsWith("/") && !/^[a-z][\w+.-]*:/i.test(path);
  return inside && /\.pdf$/i.test(path) ? path : undefined;
}

const old = () =>
  refusal(
    "rejected",
    "This library was made by an older EndNote, which keeps it in another form. In EndNote: File › Export, as XML. Then choose that file here.",
  );
const notOne = () => refusal("rejected", "This file is not a library of EndNote.");

const isThere = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** The `.Data` folder of a library: the one with its name, or the only one beside it. */
async function dataOf(file: string): Promise<string | undefined> {
  const folder = dirname(file);
  const all = (await readdir(folder)).filter((name) => /\.data$/i.test(name));
  const own = `${basename(file, extname(file))}.data`.toLowerCase();
  const name =
    all.find((one) => one.toLowerCase() === own) ?? (all.length === 1 ? all[0] : undefined);
  return name === undefined ? undefined : join(folder, name);
}

async function isSqlite(file: string): Promise<boolean> {
  const handle = await open(file, "r");
  try {
    const start = Buffer.alloc(16);
    await handle.read(start, 0, 16, 0);
    return start.toString("latin1") === "SQLite format 3\0";
  } finally {
    await handle.close();
  }
}

type Row = Readonly<Record<string, string | number | null>>;

/** The references of a database, from a copy: EndNote may have it open. Nothing when it has none of our tables. */
async function fromDatabase(file: string): Promise<EndnoteReference[] | undefined> {
  if (!(await isSqlite(file))) throw old();
  const work = await mkdtemp(join(tmpdir(), "kq-endnote-"));
  try {
    const copy = join(work, "library.db");
    await copyFile(file, copy);
    // What EndNote has not put in the file yet.
    if (await isThere(`${file}-wal`)) await copyFile(`${file}-wal`, `${copy}-wal`);
    const database = new DatabaseSync(copy);
    try {
      const has = (table: string) =>
        database.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(table) !== undefined;
      if (!has("refs")) return undefined;
      const pdfs = new Map<number, string>();
      if (has("file_res"))
        for (const row of database
          .prepare("SELECT refs_id, file_path FROM file_res ORDER BY file_pos")
          .all() as Row[]) {
          const path = attached(String(row.file_path));
          if (path !== undefined && !pdfs.has(Number(row.refs_id)))
            pdfs.set(Number(row.refs_id), path);
        }
      return (
        database.prepare("SELECT * FROM refs WHERE trash_state = 0 ORDER BY id").all() as Row[]
      ).map((row): EndnoteReference => {
        const text = (name: string) => String(row[name] ?? "").trim();
        return {
          id: text("id"),
          type: typeOf(Number(row.reference_type), "database"),
          title: lines(text("title")).join(" "),
          authors: lines(text("author")),
          year: text("year"),
          container: lines(text("secondary_title") || text("alternate_title")).join(" "),
          volume: text("volume"),
          issue: text("number"),
          pages: text("pages"),
          publisher: text("publisher"),
          abstract: text("abstract"),
          keywords: keywordsIn([text("keywords")]),
          number: lines(text("isbn"))[0] ?? "",
          doi: doiIn(text("electronic_resource_number")),
          url: lines(text("url"))[0] ?? "",
          language: text("language"),
          notes: text("research_notes").replace(/\r\n?/g, "\n\n"),
          pdf: pdfs.get(Number(row.id)),
        };
      });
    } finally {
      database.close();
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

const parts = (node: XmlElement): XmlElement[] =>
  node.children.filter((child): child is XmlElement => typeof child !== "string");
const wordsOf = (node: XmlElement): string =>
  node.children.map((child) => (typeof child === "string" ? child : wordsOf(child))).join("");
/** Everything at this path under a node, in the order of the file. */
const at = (node: XmlElement, ...path: readonly string[]): XmlElement[] =>
  path.reduce<XmlElement[]>(
    (found, name) => found.flatMap(parts).filter((part) => part.name === name),
    [node],
  );

/** The references of the XML that EndNote exports. */
function fromXml(data: Buffer): EndnoteReference[] | undefined {
  const root = parseXml(data);
  if (root?.name !== "xml") return undefined;
  return at(root, "records", "record").map((record, index): EndnoteReference => {
    const all = (...path: readonly string[]) =>
      at(record, ...path)
        .map((node) => wordsOf(node).trim())
        .filter((text) => text !== "");
    const text = (...path: readonly string[]) => all(...path)[0] ?? "";
    return {
      id: text("rec-number") || String(index + 1),
      type: typeOf(Number(text("ref-type")), "xml"),
      title: text("titles", "title"),
      authors: all("contributors", "authors", "author"),
      year: text("dates", "year"),
      container: text("titles", "secondary-title") || text("periodical", "full-title"),
      volume: text("volume"),
      issue: text("number"),
      pages: text("pages"),
      publisher: text("publisher"),
      abstract: text("abstract"),
      keywords: keywordsIn(all("keywords", "keyword")),
      number: lines(text("isbn"))[0] ?? "",
      doi: doiIn(text("electronic-resource-num")),
      url: text("urls", "related-urls", "url"),
      language: text("language"),
      notes: all("research-notes").join("\n\n"),
      pdf: all("urls", "pdf-urls", "url")
        .map(attached)
        .find((path) => path !== undefined),
    };
  });
}

/** A file of an `.enlx`, in a folder that lasts as long as `use`. */
async function unpacked<T>(
  archive: string,
  only: (name: string) => boolean,
  use: (folder: string) => Promise<T>,
): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "kq-endnote-"));
  try {
    await extractZip(
      archive,
      folder,
      { maxBytes: 2 * 1024 ** 3, maxEntries: 200_000 },
      new AbortController().signal,
      only,
    ).catch((error: unknown) => {
      throw error instanceof Refused
        ? refusal(
            "rejected",
            "This .enlx could not be read. In EndNote, open it and choose the library that it makes, the file .enl.",
          )
        : error;
    });
    return await use(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export async function readEndnote(file: string): Promise<EndnoteLibrary> {
  if (!(await isThere(file))) throw refusal("not_found", "This file is not there any more.");
  const kind = extname(file).toLowerCase();
  const name = basename(file, extname(file));
  if (kind === ".enlx") {
    const references = await unpacked(
      file,
      (one) => one === "sdb/sdb.eni",
      async (folder) => {
        const database = join(folder, "sdb", "sdb.eni");
        return (await isThere(database)) ? fromDatabase(database) : undefined;
      },
    );
    if (references === undefined) throw notOne();
    return { name, references, pdfs: { archive: file } };
  }
  if (kind !== ".enl" && kind !== ".xml") throw notOne();
  const data = await dataOf(file);
  const folder = data === undefined ? undefined : join(data, "PDF");
  const pdfs = folder !== undefined && (await isThere(folder)) ? { folder } : undefined;
  if (kind === ".xml") {
    const references = fromXml(await readFile(file));
    if (references === undefined) throw notOne();
    return { name, references, pdfs };
  }
  // The database is in one of the two, and the other says nothing or has none of the references.
  const inData = data === undefined ? undefined : join(data, "sdb", "sdb.eni");
  const references =
    (inData !== undefined && (await isThere(inData)) ? await fromDatabase(inData) : undefined) ??
    (await fromDatabase(file));
  if (references === undefined)
    throw refusal(
      "rejected",
      "The folder of this library is not beside it: it has its name and ends in .Data. Put both in the same folder, or choose the library in one file, .enlx.",
    );
  return { name, references, pdfs };
}

/** The PDFs of some references. One that is not there, that is too large or that is not a PDF has nothing. */
export async function endnotePdfs(
  { pdfs }: EndnoteLibrary,
  some: readonly EndnoteReference[],
): Promise<Map<EndnoteReference, Buffer | undefined>> {
  const wanted = some.filter(({ pdf }) => pdf !== undefined);
  const from = async (folder: string) => {
    const copied = new Map<EndnoteReference, Buffer | undefined>();
    for (const reference of wanted) {
      const path = join(folder, reference.pdf ?? "");
      const found = await stat(path).catch(() => undefined);
      const bytes =
        found?.isFile() && found.size <= MAX_ASSET_BYTES
          ? await readFile(path).catch(() => undefined)
          : undefined;
      copied.set(reference, bytes !== undefined && isPdf(bytes) ? bytes : undefined);
    }
    return copied;
  };
  if (pdfs === undefined || wanted.length === 0)
    return new Map(wanted.map((one) => [one, undefined]));
  if ("folder" in pdfs) return from(pdfs.folder);
  const names = new Set(wanted.map(({ pdf }) => `PDF/${pdf}`));
  return unpacked(
    pdfs.archive,
    (one) => names.has(one),
    (folder) => from(join(folder, "PDF")),
  );
}

/** The reference in CSL, as any other import gives it. */
export function endnoteCsl(one: EndnoteReference): Record<string, unknown> {
  const year = /\d{4}/.exec(one.year)?.[0];
  const written = {
    title: one.title,
    "container-title": one.container,
    volume: one.volume,
    issue: one.issue,
    page: one.pages,
    publisher: one.publisher,
    abstract: one.abstract,
    DOI: one.doi,
    URL: one.url,
    language: one.language,
    // One field for both: the number of a journal has eight figures, and that of a book ten or thirteen.
    [/^\d{4}-?\d{3}[\dxX]\b/.test(one.number) ? "ISSN" : "ISBN"]: one.number,
  };
  return {
    type: one.type,
    ...Object.fromEntries(Object.entries(written).filter(([, value]) => value !== "")),
    ...(one.authors.length === 0 ? {} : { author: one.authors.map(authorOf) }),
    ...(year === undefined ? {} : { issued: { "date-parts": [[Number(year)]] } }),
    ...(one.keywords.length === 0 ? {} : { keyword: one.keywords }),
    endnote: one.id,
  };
}

/** "Last, First"; what ends in a comma is an institution, which writes each comma of its own twice. */
function authorOf(name: string): Record<string, string> {
  if (/,\s*$/.test(name)) return { literal: name.replace(/,\s*$/, "").replaceAll(",,", ",") };
  const [family = "", ...given] = name.split(",");
  const first = given.join(",").trim();
  return first === "" ? { literal: family.trim() } : { family: family.trim(), given: first };
}
