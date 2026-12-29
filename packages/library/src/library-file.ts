/**
 * A whole library in one file, for another person who uses the application (ADR-0112 decision 6): its records, one kind in
 * each `.jsonl`, and the articles that its owner chose.
 *
 * What goes is the catalog's own list of record folders, so a kind that is added to the catalog goes too. The ledger, the
 * index, what waits for a decision of its owner and what they think of a reference stay. A path of the owner's computer goes as
 * the name of its last part, and an entry of their reference manager does not go: it has their notes.
 */
import { createReadStream, existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { asBytes } from "./admission.js";
import { assetPath, sha256Bytes } from "./assets.js";
import { loadCatalogState, RECORD_DIRECTORIES, readProblems } from "./catalog.js";
import { describeSource } from "./descriptors.js";
import { grouped } from "./grouped.js";
import { type AssetRecord, IMPORT_FORMAT } from "./records.js";
import { TAXONOMY_APPROVAL_DIRECTORY, TAXONOMY_DIRECTORY } from "./taxonomy.js";

export const LIBRARY_FILE_KIND = "kinquiria-library";
export const LIBRARY_FILE_VERSION = 1;
const HEADER = "library.json";

/** Which articles go: none, those that somebody says anybody can read, or all. */
export type ArticleChoice = "none" | "open" | "all";

export interface LibraryFileHeader {
  readonly kind: typeof LIBRARY_FILE_KIND;
  readonly schemaVersion: number;
  readonly id: string;
  readonly name: string;
  readonly at: string;
  readonly references: number;
  readonly articles: number;
}
interface Weight {
  readonly count: number;
  readonly bytes: number;
}
export interface LibraryContents {
  readonly references: number;
  /** Deleted references, which are part of the history. */
  readonly deleted: number;
  readonly open: Weight;
  readonly all: Weight;
}

/** What is wrong with a file, in words for the person. */
export class LibraryFileProblem extends Error {}

const FOLDERS = [...RECORD_DIRECTORIES, TAXONOMY_DIRECTORY, TAXONOMY_APPROVAL_DIRECTORY];
const kindOf = (directory: string) => directory.slice("library/".length);
/** A name that is one file on every system. */
const RECORD_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const BLOB = /^[0-9a-f]{64}$/;
const AT_ONCE = 64;
/** The words of a library, which the application adds to line by line: its themes, its concepts and the keywords of the person. */
const WORDS = ["taxonomy", "concepts", "assertions"] as const;
const wordsPath = (name: string) => `vocabulary/${name}.jsonl`;
/** The fields of those lines that name references. */
const REFERENCES = new Set(["ref", "refs", "examined"]);
/** Far more than an import of a hundred thousand references. */
const MOST_IN_A_LINE = 64 * 1024 ** 2;

/** Each of `items` in order, some at a time: a library has tens of thousands of small files. */
async function inBatches<T, R>(
  items: readonly T[],
  signal: AbortSignal | undefined,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const done: R[] = [];
  for (let at = 0; at < items.length; at += AT_ONCE) {
    signal?.throwIfAborted();
    done.push(...(await Promise.all(items.slice(at, at + AT_ONCE).map(work))));
  }
  return done;
}

/** The fields that say where something was read. */
const PLACES = new Set(["inputName", "retrievedFrom"]);
const lastPart = (path: string) =>
  path
    .split(/[\\/]+/)
    .filter(Boolean)
    .at(-1) ?? "file";

/** The same value without the folders where its files were: of a path the name of the file is left. */
export function withoutFolders(value: unknown, key = ""): unknown {
  if (typeof value === "string")
    return (PLACES.has(key) && !/^https?:\/\//i.test(value)) || /^file:/i.test(value)
      ? lastPart(value)
      : value;
  if (Array.isArray(value)) return value.map((one) => withoutFolders(one, key));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutFolders(v, k)]));
}

/**
 * The formats that a reference manager writes. An entry of theirs has what the person wrote for themselves (a note, an
 * opinion, a group) and where their files are, each program in fields of its own: the entry stays, and what was read of it goes.
 */
const OF_A_PERSON: ReadonlySet<string> = new Set([
  IMPORT_FORMAT.bibtex,
  IMPORT_FORMAT.ris,
  IMPORT_FORMAT.cslJson,
]);
const NOT_HERE = "(the entry as it was imported is not in an exported library)";

type Loose = Record<string, unknown>;
/** A record without what is only its owner's. `personal`: the imports that came from their reference manager. */
function toShare(record: Loose, personal: ReadonlySet<unknown>): Loose {
  if (Array.isArray(record.entryRecords) && personal.has(record.id))
    return {
      ...record,
      entryRecords: (record.entryRecords as Loose[]).map((one) => ({ ...one, rawText: NOT_HERE })),
    };
  if (!personal.has(record.importId)) return record;
  // Something that waits for a decision, with its entry; and what an entry declared, with its field of notes.
  const { rawText: _entry, ...rest } = record;
  if (typeof rest.fields !== "object" || rest.fields === null) return rest;
  const { comments: _notes, ...fields } = rest.fields as Loose;
  return { ...rest, fields };
}

/** A library names its own references as `<library>:<source>`: the same line, in a library with the name `to`. */
export function renamedIn(value: unknown, from: string, to: string): unknown {
  if (typeof value === "string")
    return value.startsWith(`${from}:`) ? `${to}${value.slice(from.length)}` : value;
  if (Array.isArray(value)) return value.map((one) => renamedIn(one, from, to));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [
      key,
      REFERENCES.has(key) ? renamedIn(one, from, to) : one,
    ]),
  );
}

/** Each line of a file that is somebody else's: one that no library writes is refused before it fills the memory. */
async function* linesOf(file: string): AsyncGenerator<string> {
  let begun: string[] = [];
  let size = 0;
  for await (const chunk of createReadStream(file, "utf8") as AsyncIterable<string>) {
    const [first = "", ...more] = chunk.split("\n");
    begun.push(first);
    size += first.length;
    if (size > MOST_IN_A_LINE) throw new LibraryFileProblem("a line is too long");
    if (more.length === 0) continue;
    const last = more.pop() ?? "";
    yield* [begun.join(""), ...more].filter((line) => line !== "");
    begun = [last];
    size = last.length;
  }
  const last = begun.join("");
  if (last !== "") yield last;
}
const recordOf = (line: string): Loose => {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    // Said below.
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new LibraryFileProblem("a record cannot be read");
  return value as Loose;
};

/** The articles of the references that are in sight, by reference: each with the text that was read from it. */
async function articlesOf(root: string) {
  const { state } = loadCatalogState(root);
  const sourceOf = new Map(state.versions.map(({ id, sourceId }) => [id, sourceId]));
  const present = new Set(state.sources.map(({ id }) => id));
  const descriptors = grouped(state.descriptors, ({ sourceId }) => sourceId);
  const sizes = new Map<string, number>();
  for (const { byteHash } of state.assets) {
    if (sizes.has(byteHash)) continue;
    const file = await stat(assetPath(root, byteHash)).catch(() => undefined);
    if (file?.isFile()) sizes.set(byteHash, file.size);
  }
  const stored = state.assets.filter(({ byteHash }) => sizes.has(byteHash));
  const bySource = [...grouped(stored, (asset) => sourceOf.get(asset.sourceVersionId) ?? "")]
    .filter(([sourceId]) => present.has(sourceId))
    .map(([sourceId, assets]) => ({
      assets,
      open: describeSource(descriptors.get(sourceId) ?? [], sourceId).openAccess.value === true,
    }));
  const weigh = (articles: readonly { readonly assets: readonly AssetRecord[] }[]): Weight => {
    const hashes = new Set(articles.flatMap(({ assets }) => assets.map((one) => one.byteHash)));
    return {
      count: articles.length,
      bytes: [...hashes].reduce((sum, hash) => sum + (sizes.get(hash) ?? 0), 0),
    };
  };
  return { state, bySource, weigh };
}

/** What a file of this library would hold, so that its owner can choose. */
export async function libraryContents(root: string): Promise<LibraryContents> {
  const { state, bySource, weigh } = await articlesOf(root);
  const kept = new Set(state.sources.map(({ id }) => id));
  const gone = new Set(state.exclusions.map(({ sourceId }) => sourceId));
  return {
    references: kept.size,
    deleted: [...gone].filter((id) => !kept.has(id)).length,
    open: weigh(bySource.filter(({ open }) => open)),
    all: weigh(bySource),
  };
}

/**
 * Writes in the empty folder `to` what the file has. An article is not copied: `from` says where its bytes are. The hash of
 * each record is written again, because a folder may have been taken out of it.
 */
export async function packLibrary(input: {
  readonly root: string;
  readonly to: string;
  readonly id: string;
  readonly name: string;
  readonly at: string;
  readonly articles: ArticleChoice;
  readonly signal?: AbortSignal;
}): Promise<{
  readonly header: LibraryFileHeader;
  readonly files: readonly { readonly path: string; readonly from?: string }[];
}> {
  const { root, to, signal } = input;
  const { state, bySource } = await articlesOf(root);
  const chosen = bySource.filter(
    ({ open }) => input.articles === "all" || (input.articles === "open" && open),
  );
  const assets = new Map(chosen.flatMap((one) => one.assets.map((asset) => [asset.id, asset])));
  const header: LibraryFileHeader = {
    kind: LIBRARY_FILE_KIND,
    schemaVersion: LIBRARY_FILE_VERSION,
    id: input.id,
    name: input.name,
    at: input.at,
    references: state.sources.length,
    articles: chosen.length,
  };
  await writeFile(join(to, HEADER), `${JSON.stringify(header, null, 2)}\n`);
  await mkdir(join(to, "records"));
  const files: { path: string; from?: string }[] = [{ path: HEADER }];
  const personal = new Set(
    state.imports.filter(({ format }) => OF_A_PERSON.has(format)).map(({ id }) => id),
  );
  for (const directory of FOLDERS) {
    const names = (await readdir(join(root, directory)).catch(() => [] as string[]))
      .filter((name) => name.endsWith(".json") && RECORD_ID.test(name.slice(0, -5)))
      .filter((name) => kindOf(directory) !== "assets" || assets.has(name.slice(0, -5)))
      .sort();
    if (names.length === 0) continue;
    const lines = await inBatches(names, signal, async (name) => {
      const { canonicalHash: _, ...record } = toShare(
        withoutFolders(JSON.parse(await readFile(join(root, directory, name), "utf8"))) as Loose,
        personal,
      );
      // An article that stays is not named by what goes.
      if (Array.isArray(record.assetIds))
        record.assetIds = record.assetIds.filter((id) => assets.has(id));
      return JSON.stringify(record);
    });
    const path = `records/${kindOf(directory)}.jsonl`;
    await writeFile(join(to, path), `${lines.join("\n")}\n`);
    files.push({ path });
  }
  for (const name of WORDS) {
    const path = wordsPath(name);
    const text = await readFile(join(root, path), "utf8").catch(() => "");
    if (text.trim() === "") continue;
    await mkdir(join(to, "vocabulary"), { recursive: true });
    await writeFile(join(to, path), text);
    files.push({ path });
  }
  const blobs = new Set([...assets.values()].map(({ byteHash }) => byteHash));
  for (const hash of [...blobs].sort())
    files.push({ path: `articles/${hash.slice(7)}`, from: assetPath(root, hash) });
  return { header, files };
}

/** What a file says of itself. It is somebody else's: every value is checked. */
export async function readLibraryHeader(folder: string): Promise<LibraryFileHeader> {
  const value = await readFile(join(folder, HEADER), "utf8")
    .then((text) => JSON.parse(text) as Partial<LibraryFileHeader> | null)
    .catch(() => null);
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (value?.kind !== LIBRARY_FILE_KIND || typeof value.schemaVersion !== "number")
    throw new LibraryFileProblem("not a library");
  if (value.schemaVersion > LIBRARY_FILE_VERSION) throw new LibraryFileProblem("later version");
  if (
    typeof value.id !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,62}$/.test(value.id) ||
    typeof value.name !== "string" ||
    value.name.trim() === "" ||
    value.name.length > 200 ||
    !Number.isFinite(Date.parse(String(value.at))) ||
    !count(value.references) ||
    !count(value.articles)
  )
    throw new LibraryFileProblem("not a library");
  return value as LibraryFileHeader;
}

/**
 * Makes in `root` the records, the words and the articles of an unpacked file. Nothing is a library there until all of it is
 * right. `ids`: the library's id in the file and the one it will have, by which its words name the references.
 */
export async function unpackLibrary(
  folder: string,
  root: string,
  ids: { readonly from: string; readonly to: string },
  signal?: AbortSignal,
): Promise<void> {
  for (const directory of FOLDERS) {
    const file = join(folder, "records", `${kindOf(directory)}.jsonl`);
    if (!existsSync(file)) continue;
    await mkdir(join(root, directory), { recursive: true });
    let batch: string[] = [];
    let size = 0;
    const write = async () => {
      const lines = batch;
      batch = [];
      size = 0;
      await inBatches(lines, signal, async (line) => {
        const record = recordOf(line);
        const { id } = record;
        if (typeof id !== "string" || !RECORD_ID.test(id))
          throw new LibraryFileProblem("a record cannot be read");
        // A name that is there already is the same record twice, which no library has.
        await writeFile(join(root, directory, `${id}.json`), asBytes(record).bytes, { flag: "wx" });
      });
    };
    for await (const line of linesOf(file)) {
      batch.push(line);
      size += line.length;
      if (batch.length === AT_ONCE || size > MOST_IN_A_LINE) await write();
    }
    await write();
  }
  await mkdir(join(root, "library"), { recursive: true });
  const problems = readProblems(root);
  if (problems.length > 0) throw new LibraryFileProblem(problems[0]);

  for (const name of WORDS) {
    const file = join(folder, wordsPath(name));
    if (!existsSync(file)) continue;
    signal?.throwIfAborted();
    const lines: string[] = [];
    for await (const line of linesOf(file))
      lines.push(`${JSON.stringify(renamedIn(recordOf(line), ids.from, ids.to))}\n`);
    await mkdir(join(root, "vocabulary"), { recursive: true });
    await writeFile(join(root, wordsPath(name)), lines.join(""), { mode: 0o600 });
  }

  const names = await readdir(join(folder, "articles")).catch(() => [] as string[]);
  for (const name of names) {
    signal?.throwIfAborted();
    const from = join(folder, "articles", name);
    if (!BLOB.test(name) || sha256Bytes(await readFile(from)) !== `sha256:${name}`)
      throw new LibraryFileProblem("an article is not the one it says");
    const to = assetPath(root, `sha256:${name}`);
    await mkdir(join(to, ".."), { recursive: true });
    await copyFile(from, to);
  }
}
