/**
 * A whole library in one file, for another person who uses the application (ADR-0112 decision 6): its records, one kind in
 * each `.jsonl`, and the articles that its owner chose.
 *
 * What goes is the catalog's own list of record folders, so a kind that is added to the catalog goes too. The ledger, the
 * index and what a person thinks of a reference stay. A path of the owner's computer goes as the name of its last part.
 */
import { createReadStream, existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { asBytes } from "./admission.js";
import { assetPath, sha256Bytes } from "./assets.js";
import { loadCatalogState, RECORD_DIRECTORIES, readProblems } from "./catalog.js";
import { describeSource } from "./descriptors.js";
import { grouped } from "./grouped.js";
import type { AssetRecord } from "./records.js";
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

// The folders of a person's computer: in their home, on a disk that is connected, or on a drive of Windows. Not the path of
// a web page, which has a name before it. BibTeX writes them as "{/home/ada/a.pdf}", ":home/ada/a.pdf:" or "C\:\\Users\\".
const OWN_FOLDER =
  /(?:file:\/\/)?(?:(?:(?<![\w.~-])\/|(?<=[{:;]))(?:home|root|Users|media|mnt|run|Volumes)\/|(?<![A-Za-z])[A-Za-z]\\?:(?=[\\/])(?!\/\/))[\\/]*(?:[^\\/\n"{}<>|;:,]+[\\/]+)*/g;
const WHOLE_PATH = /^(?:file:\/\/)?(?:\/|\\\\|[A-Za-z]:[\\/])/;
/** The fields that say where something was read. */
const PLACES = new Set(["inputName", "retrievedFrom"]);

/** The same value without the folders of the computer it was made on. */
export function withoutFolders(value: unknown, key = ""): unknown {
  if (typeof value === "string") {
    if (PLACES.has(key) && WHOLE_PATH.test(value))
      return (
        value
          .split(/[\\/]+/)
          .filter(Boolean)
          .at(-1) ?? "file"
      );
    return value.replace(OWN_FOLDER, "");
  }
  if (Array.isArray(value)) return value.map((one) => withoutFolders(one, key));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutFolders(v, k)]));
}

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
  for (const directory of FOLDERS) {
    const names = (await readdir(join(root, directory)).catch(() => [] as string[]))
      .filter((name) => name.endsWith(".json") && RECORD_ID.test(name.slice(0, -5)))
      .filter((name) => kindOf(directory) !== "assets" || assets.has(name.slice(0, -5)))
      .sort();
    if (names.length === 0) continue;
    const lines = await inBatches(names, signal, async (name) => {
      const { canonicalHash: _, ...record } = withoutFolders(
        JSON.parse(await readFile(join(root, directory, name), "utf8")),
      ) as Record<string, unknown>;
      // An article that stays is not named by what goes.
      if (Array.isArray(record.assetIds))
        record.assetIds = record.assetIds.filter((id) => assets.has(id));
      return JSON.stringify(record);
    });
    const path = `records/${kindOf(directory)}.jsonl`;
    await writeFile(join(to, path), `${lines.join("\n")}\n`);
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

/** Makes in `root` the records and the articles of an unpacked file. Nothing is a library there until all of it is right. */
export async function unpackLibrary(
  folder: string,
  root: string,
  signal?: AbortSignal,
): Promise<void> {
  for (const directory of FOLDERS) {
    const file = join(folder, "records", `${kindOf(directory)}.jsonl`);
    if (!existsSync(file)) continue;
    await mkdir(join(root, directory), { recursive: true });
    let batch: string[] = [];
    const write = async () => {
      const lines = batch;
      batch = [];
      await inBatches(lines, signal, async (line) => {
        let record: Record<string, unknown> | null = null;
        try {
          record = JSON.parse(line);
        } catch {
          // Said below with the ones that have no id.
        }
        const id = record?.id;
        if (record === null || typeof id !== "string" || !RECORD_ID.test(id))
          throw new LibraryFileProblem("a record cannot be read");
        // A name that is there already is the same record twice, which no library has.
        await writeFile(join(root, directory, `${id}.json`), asBytes(record).bytes, { flag: "wx" });
      });
    };
    for await (const line of createInterface({ input: createReadStream(file) })) {
      if (line !== "") batch.push(line);
      if (batch.length === AT_ONCE) await write();
    }
    await write();
  }
  await mkdir(join(root, "library"), { recursive: true });
  const problems = readProblems(root);
  if (problems.length > 0) throw new LibraryFileProblem(problems[0]);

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
