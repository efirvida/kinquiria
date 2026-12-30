/**
 * The generic document service (ADR-0060 §2): one read that tells the format, one write against a
 * revision, create, rename and delete, and the one `revisionOf` and the one atomic write that
 * `manuscript.ts`, `map.ts` and `notebook.ts` used to repeat. Every path is confined to the
 * project by the harness's `workspacePath`, and for these mutating methods also kept inside the
 * project itself (the harness lets a read reach a library folder outside it), out of `.git` and
 * out of the ledger journal. A message never echoes file content or a path outside the project.
 */

import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import {
  chmod,
  constants,
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join, posix, sep } from "node:path";
import { isKeptFile } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import {
  candidatesOf,
  chooseViewer,
  decodeText,
  delimiterOf,
  encodeText,
  type FormatId,
  formatOf,
  isTextFormat,
  type JsonValidators,
  mediaTypeOf,
  missingIn,
  outlineOf,
  panelsOf,
  parseChart,
  parseCrate,
  parseCsv,
  parseFigure,
  SNIFF_BYTES,
  sniff,
  sniffDelimiter,
  type TextEncoding,
  titleOf,
  validateContent,
} from "@kinquiria/formats";
import type { AllCameFrom, CameFrom } from "./came-from.js";
import { copyNames } from "./copy-names.js";
import { indexRows, type RowIndex, readRows } from "./csv-rows.js";
import { domainAsync, InvalidParams, MethodError, refusal } from "./errors.js";
import { errno, sha256OfFile } from "./file-io.js";
import { fillFolder } from "./fill-folder.js";
import type { History, HistoryAuthor } from "./history.js";
import { inTurn } from "./in-turn.js";
import {
  emptyNotebook,
  languageOf,
  parseNotebook,
  serializeNotebook,
  validateNotebook,
} from "./ipynb.js";
import { emptyCanvas, parseCanvas, serializeCanvas, validateCanvas } from "./json-canvas.js";
import type { Methods } from "./methods.js";
import { type Originals, originalData } from "./originals.js";
import { confineToProject } from "./project-path.js";
import { skippedPath } from "./project-scan.js";
import { type Discard, discardTo } from "./trash.js";
import { readViewerSettings } from "./viewers.js";

/** What a new file begins with: a notebook and a canvas with nothing in them are not an empty file. */
export function newText(path: string): string {
  const format = formatOf(path);
  if (format === "canvas") return serializeCanvas(emptyCanvas());
  return format === "ipynb" ? serializeNotebook(emptyNotebook(randomUUID())) : "";
}

/** Text the server reads whole, and so the most `maxBytes` may ask for. */
export const MAX_READ_BYTES = 16 * 1024 * 1024;
/** What `files.read2` hands back as content unless asked for more: the size the editor is built for. */
export const DEFAULT_READ_BYTES = 2 * 1024 * 1024;
/** Above this a table is not parsed for its facts, which would stall the server: its rows are counted as they pass. */
const MAX_CSV_BYTES = 16 * 1024 * 1024;

/** The most rows one `files.rows` gives. */
const MAX_ROWS = 5000;

/** The most `files.write` and `files.create` accept, by format. */
const WRITE_LIMITS: Readonly<Partial<Record<FormatId, number>>> = {
  latex: 8 * 1024 * 1024,
  canvas: 8 * 1024 * 1024,
  ipynb: 32 * 1024 * 1024,
};
const DEFAULT_WRITE_LIMIT = 16 * 1024 * 1024;
/** Names tried for a new file (`Untitled.py`, `Untitled-2.py`, ...). */
const MAX_FREE_NAMES = 1000;

const VALIDATORS: JsonValidators = { ipynb: validateNotebook, canvas: validateCanvas };

type ReadResult = Methods["files.read2"]["result"];
type Changed = (paths: readonly string[], revisions: Readonly<Record<string, string>>) => void;

export interface DocumentServiceOptions {
  readonly projectDir: string;
  /** Called once per change made through this service, with the new revision of each path (`absent` when gone). */
  readonly changed: Changed;
  /** The versions of the texts (ADR-0086): told of each write, and of a change made by another program. */
  readonly history?: Pick<History, "wrote" | "outside" | "moved">;
  /** Whether this file is not the person's to change: the text of a copy to review (ADR-0086 decision 9). */
  readonly locked?: (path: string) => boolean;
  /** The files the person keeps as they came: not changed and not deleted. */
  readonly originals?: Pick<Originals, "of" | "moved">;
  /** Where the copies of files of other computers came from. */
  readonly cameFrom?: Pick<AllCameFrom, "of" | "moved" | "gone">;
  readonly columns?: { moved(from: string, to: string): void };
  /** Where what is deleted goes. Default: it is deleted for good. */
  readonly discard?: Discard;
  /** For tests: the rename that makes a write visible. */
  readonly renameFn?: typeof rename;
}

/** What is said of where a file came from. */
export const cameSaid = (from: CameFrom, revision: string) => {
  const { computer, path, at, line, number, modules } = from;
  return {
    computer,
    path,
    at,
    changed: from.revision !== revision,
    ...(line === undefined ? {} : { line }),
    ...(number === undefined ? {} : { number }),
    ...(modules === undefined ? {} : { modules: [...modules] }),
  };
};

export interface Commit {
  /** The path as the project names it, and the absolute path to write. */
  readonly rel: string;
  readonly target: string;
  readonly bytes: Buffer;
  readonly baseRevision: string;
  /** The most the file may be, before and after the write. */
  readonly limit: number;
  /** The refusal for bytes above `limit`. */
  readonly tooLarge: () => MethodError;
  /** Who writes it, for its versions. Default: the person. */
  readonly by?: HistoryAuthor;
}

const LEDGER_JOURNAL = /(^|\/)ledger\/journal(\/|$)/;

/** The one `revisionOf`: `sha256:` and the hex of the bytes. */
export const revisionOf = (bytes: Buffer): string => contentHash(bytes);

const ABSENT = "absent";
/** Why the text of a copy to review stays as it came. */
export const reviewCopy = (): MethodError =>
  refusal(
    "rejected",
    "this is a copy to review: its text is not changed, and what you change becomes a suggestion",
  );

export function createDocumentService(options: DocumentServiceOptions) {
  const renameFn = options.renameFn ?? rename;

  /** The path inside the project, as the project names it. Resolved per call: the harness realpaths the root itself. */
  // Reads and every change go through here: the application's folder is not a folder of files (ADR-0067 d.7).
  const confine = (path: string) => confineToProject(options.projectDir, path, "files");
  /** The same for looking: a kept figure or table opens as the file it is. */
  const toRead = (path: string) => confineToProject(options.projectDir, path, "read");

  /** A path that does not exist yet: a file where a folder should be is a refusal, not an absence. */
  const writableNew = (path: string) => {
    try {
      return writable(path);
    } catch (error) {
      if (error instanceof MethodError && error.code === "not_found")
        throw refusal("rejected", "a parent of the path is not a folder");
      throw error;
    }
  };

  /** Where a write may go: not the project itself, not `.git`, not the ledger's journal. */
  const writable = (path: string) => {
    const place = confine(path);
    if (place.rel === "" || place.rel === ".")
      throw refusal("rejected", "the project folder itself cannot be changed");
    if (place.rel.split("/").includes(".git"))
      throw refusal("rejected", "the .git folder is not changed from here");
    if (LEDGER_JOURNAL.test(place.rel))
      throw refusal("rejected", "the ledger is changed only through its own tools");
    return place;
  };

  /** Refuses to change a file of a copy to review, or a folder that has one. */
  const unlocked = (rel: string): void => {
    if (options.locked?.(rel)) throw reviewCopy();
  };
  /** Refuses to change or delete a file that is kept as it came. */
  const changeable = (rel: string): void => {
    unlocked(rel);
    if (options.originals?.of(rel) !== undefined) throw originalData();
  };
  const discard = options.discard ?? discardTo(undefined);

  // Writes, creations, renames and deletions take one at a time, so a revision check and its write are one step.
  const serial = inTurn();

  // The revision last announced per file, so a watcher does not repeat what a change here announced.
  const announced = new Map<string, string>();
  const announce = (revisions: Readonly<Record<string, string>>) => {
    for (const [path, revision] of Object.entries(revisions)) announced.set(path, revision);
    options.changed(Object.keys(revisions), revisions);
  };

  /** The bytes of a regular file small enough to hold in memory. */
  async function readBytes(target: string, limit: number): Promise<Buffer> {
    try {
      const stat = await lstat(target);
      if (!stat.isFile()) throw refusal("rejected", "not a file");
      if (stat.size > limit) throw refusal("rejected", "file too large");
      return await readFile(target);
    } catch (error) {
      if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
      throw error;
    }
  }

  /** A temporary file beside the target, then a rename: a reader sees the old file or the new. */
  async function replaceFile(target: string, bytes: Buffer): Promise<void> {
    const mode = (await lstat(target)).mode & 0o777;
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, bytes, { flag: "wx", mode });
      await renameFn(temporary, target);
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      throw error;
    }
  }

  /**
   * The watcher saw these paths change: `changed` hears of those whose content is not what was last announced. Each is
   * read in turn with the writes here: read beside one, a file as it was just before a save would be announced after it,
   * and the page would take its own older text for a change made outside.
   */
  async function noticed(
    paths: readonly string[],
    changed: (path: string, revision: string) => void,
  ): Promise<void> {
    for (const path of paths) {
      if (skippedPath(path)) continue;
      await serial(async () => {
        const { target, rel } = confine(path);
        const bytes = await readFile(target).catch((error: unknown) => {
          if (errno(error) === "ENOENT") return undefined;
          throw error;
        });
        const revision = bytes === undefined ? ABSENT : revisionOf(bytes);
        if (announced.get(rel) === revision) return;
        if (bytes !== undefined) void options.history?.outside(rel, bytes);
        announced.set(rel, revision);
        changed(rel, revision);
      }).catch(() => undefined); // Outside the project, a symlink, unreadable: not ours to announce.
    }
  }

  /**
   * The one write of an existing file: check the size, then the revision, then replace it and
   * announce. The three aliases and `files.write` all end here.
   */
  function commit(change: Commit): Promise<{ revision: string }> {
    return serial(() => replaceAt(change));
  }

  /** `commit`, for who has the turn already. */
  async function replaceAt(change: Commit): Promise<{ revision: string }> {
    changeable(change.rel);
    if (change.bytes.length > change.limit) throw change.tooLarge();
    const before = await readBytes(change.target, change.limit);
    const current = revisionOf(before);
    if (current !== change.baseRevision)
      throw refusal("conflict", "the file changed since it was read", undefined, {
        revision: current,
      });
    await replaceFile(change.target, change.bytes);
    const revision = revisionOf(change.bytes);
    void options.history?.wrote(change.rel, before, change.bytes, change.by);
    announce({ [change.rel]: revision });
    return { revision };
  }

  /**
   * The one creation: the name appears complete or not at all, and an existing file is never
   * replaced (written whole beside the target and linked in).
   */
  async function writeNew(target: string, bytes: Buffer): Promise<void> {
    try {
      await mkdir(dirname(target), { recursive: true });
    } catch (error) {
      if (errno(error) === "ENOTDIR" || errno(error) === "EEXIST")
        throw refusal("rejected", "a parent of the path is not a folder");
      throw error;
    }
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, bytes, { flag: "wx" });
      await link(temporary, target);
    } catch (error) {
      if (errno(error) === "EEXIST") throw refusal("rejected", "already exists");
      throw error;
    } finally {
      await unlink(temporary).catch(() => undefined);
    }
  }

  /** What `text` or `json` says, as the bytes to write for this format. */
  function bytesOf(
    format: FormatId,
    params: { readonly text?: string; readonly json?: unknown },
    fallback?: () => string,
    encoding: TextEncoding = "utf-8",
  ): Buffer {
    const { text, json } = params;
    if (text !== undefined && json !== undefined)
      throw new InvalidParams("give text or json, not both");
    if (!isTextFormat(format))
      throw refusal("rejected", "a {format} file cannot be written as text", { format });
    let content: string;
    if (json !== undefined) {
      if (format === "canvas") content = serializeCanvas(json);
      else if (format === "ipynb") content = serializeNotebook(json);
      else throw new InvalidParams("json is only for a notebook or a canvas");
    } else if (text !== undefined) content = text;
    else if (fallback !== undefined) content = fallback();
    else throw new InvalidParams("give text or json");
    const [problem] = validateContent(format, content, VALIDATORS);
    if (problem !== undefined) throw new InvalidParams(`content: ${problem}`);
    return bytesIn(content, encoding);
  }

  /** The text as this encoding writes it; what the encoding lacks is said and nothing is written. */
  function bytesIn(text: string, encoding: TextEncoding): Buffer {
    const missing = missingIn(text, encoding);
    if (missing !== undefined)
      throw refusal(
        "rejected",
        "Latin 1 does not have the character “{missing}”: choose UTF-8 for this file",
        { missing },
      );
    return Buffer.from(encodeText(text, encoding));
  }

  /** The encoding a file is written in now, which a save keeps; a file that is not text, or is gone, says nothing. */
  async function encodingOf(target: string, limit: number): Promise<TextEncoding> {
    return decodeText(await readBytes(target, limit))?.encoding ?? "utf-8";
  }

  async function readHead(target: string, length: number): Promise<Buffer> {
    const handle = await open(target, "r");
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  /** `files.read2`: the format, what can open it, its facts and, when it fits, its content. */
  async function read(params: Methods["files.read2"]["params"]): Promise<ReadResult> {
    // The branches build the variant their format names; the protocol's validator checks each one.
    return (await readDocument(params)) as ReadResult;
  }

  async function readDocument(params: Methods["files.read2"]["params"]): Promise<object> {
    const limit = params.maxBytes ?? DEFAULT_READ_BYTES;
    if (limit < 1 || limit > MAX_READ_BYTES)
      throw new InvalidParams(`maxBytes must be between 1 and ${MAX_READ_BYTES}`);
    return domainAsync(async () => {
      const { target, rel } = toRead(params.path);
      let stat: Awaited<ReturnType<typeof lstat>>;
      try {
        stat = await lstat(target);
      } catch (error) {
        if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
        throw error;
      }
      if (!stat.isFile()) throw refusal("rejected", "not a file");
      const bytes = stat.size;
      // The project's association, else its main manuscript, else the extension, else the bytes (S5).
      const settings = readViewerSettings(options.projectDir);
      const head = await readHead(target, Math.min(bytes, SNIFF_BYTES));
      const chosen = chooseViewer({
        path: rel,
        head,
        associations: settings.associations,
        ...(settings.manuscriptMain === undefined
          ? {}
          : { manuscriptMain: settings.manuscriptMain }),
      });
      const meshOfText = chosen.format === "mesh" && sniff(head) === "text";
      // As text: what a table, a notebook, a map, an SVG or a mesh is written with. The bytes still decide whether it is text.
      let format: FormatId =
        params.as === "text" &&
        (isTextFormat(chosen.format) || meshOfText || extname(rel).toLowerCase() === ".svg")
          ? "text"
          : chosen.format;
      const mediaType = mediaTypeOf(rel);
      const original = options.originals?.of(rel);
      /** What came, and whether these bytes are still that. */
      const from = options.cameFrom?.of(rel);
      const came = (revision: string) => ({
        ...(original !== undefined && {
          original: { at: original.at, changed: original.revision !== revision },
        }),
        ...(from !== undefined && { came: cameSaid(from, revision) }),
      });
      const problems = [...settings.problems, ...chosen.problems];
      const where = {
        path: rel,
        bytes,
        modified: stat.mtime.toISOString(),
        viewer: params.as === "text" && format === "text" ? "text" : chosen.viewer,
        viewerFrom: chosen.from,
        ...(problems.length === 0 ? {} : { problems }),
        ...(mediaType === undefined ? {} : { mediaType }),
        ...(isKeptFile(rel) ? { kept: true as const } : {}),
      };

      if (!isTextFormat(format)) {
        const revision = await sha256OfFile(target);
        const base = {
          ...where,
          candidates: candidatesOf(format),
          revision,
          ...came(revision),
        };
        if (format === "pdf") return { format, ...base, facts: { byteHash: revision } };
        if (format === "mesh") return { format, ...base, facts: { text: meshOfText } };
        return { format, ...base, facts: {} };
      }

      // A text format is read whole when it fits what is offered, or when its facts need the whole file.
      const needsAll = format === "csv" && bytes <= MAX_CSV_BYTES;
      const hold = bytes <= limit || needsAll;
      const raw = hold ? await readFile(target) : undefined;
      const decoded = decodeText(raw ?? (await readHead(target, SNIFF_BYTES)), raw === undefined);
      // JSON is UTF-8 by its own rule: a notebook or a map in another encoding is not one.
      const readable =
        decoded !== undefined &&
        (decoded.encoding === "utf-8" ||
          (format !== "ipynb" && format !== "canvas" && format !== "chart" && format !== "figure"));
      const text = raw === undefined || !readable ? undefined : decoded.text;
      if (!readable) format = "binary";
      const revision = raw === undefined ? await sha256OfFile(target) : revisionOf(raw);
      if (format === "binary")
        return {
          format,
          ...where,
          viewer: "binary",
          viewerFrom: "default",
          candidates: [],
          revision,
          ...came(revision),
          facts: {},
        };

      const notEdited = isKeptFile(rel)
        ? {
            limit: {
              editable: false as const,
              reason: "This is a kept result: it stays as it was kept.",
            },
          }
        : bytes > limit
          ? {
              limit: {
                editable: false as const,
                reason: `The file is larger than ${limit} bytes, so it is not opened here.`,
              },
            }
          : original !== undefined
            ? {
                limit: {
                  editable: false as const,
                  reason: "This file is kept as it came: it is not changed.",
                },
              }
            : {};
      const offered = bytes <= limit && text !== undefined;
      const base = {
        ...where,
        candidates: candidatesOf(format),
        revision,
        ...came(revision),
        ...(decoded === undefined ? {} : { encoding: decoded.encoding }),
        ...notEdited,
      };
      const asText = offered ? { content: { text } } : {};

      if (format === "csv") {
        if (text !== undefined) return { format, ...base, ...asText, facts: csvFacts(text, rel) };
        const { columns, totalRows } = await rowsIn(target, rel, await lstat(target));
        return {
          format,
          ...base,
          facts: { delimiter: delimiterOf(rel) as "," | "\t", columns: [...columns], totalRows },
        };
      }
      if (format === "latex") {
        const title = text === undefined ? undefined : titleOf(text);
        return {
          format,
          ...base,
          ...asText,
          facts: {
            outline: text === undefined ? [] : outlineOf(text).map((item) => ({ ...item })),
            ...(title === undefined ? {} : { title }),
          },
        };
      }
      if (format === "chart") {
        const chart = text === undefined ? undefined : parseChart(text);
        const facts =
          chart === undefined || "problem" in chart
            ? { series: 0, points: 0, problem: chart?.problem ?? "the file is too large to read" }
            : {
                series: chart.series.length,
                points: chart.series.reduce((sum, series) => sum + series.points.length, 0),
              };
        return { format, ...base, ...asText, facts };
      }
      if (format === "figure") {
        const figure = text === undefined ? undefined : parseFigure(text);
        const facts =
          figure === undefined || "problem" in figure
            ? { panels: 0, problem: figure?.problem ?? "the file is too large to read" }
            : { panels: panelsOf(figure).length };
        return { format, ...base, ...asText, facts };
      }
      if (format === "crate") {
        const crate = text === undefined ? undefined : parseCrate(text);
        const facts =
          crate === undefined || "problem" in crate
            ? { files: 0, problem: crate?.problem ?? "large" }
            : { files: crate.files.length };
        return { format, ...base, ...asText, facts };
      }
      if (format === "ipynb" || format === "canvas")
        return jsonRead(format, base, offered ? text : undefined, text);
      return { format, ...base, ...asText, facts: {} };
    });
  }

  function csvFacts(text: string, rel: string) {
    const delimiter = delimiterOf(rel) as "," | "\t";
    const [columns = [], ...body] = parseCsv(text, delimiter);
    return { delimiter, columns, totalRows: body.length };
  }

  /** A notebook or canvas: its parsed JSON as content, or its text and the first problem when it is not valid. */
  function jsonRead(
    format: "ipynb" | "canvas",
    base: object,
    offered: string | undefined,
    whole: string | undefined,
  ): ReadResult {
    try {
      if (whole === undefined) throw new Error("the file is too large to read as a document");
      if (format === "ipynb") {
        const notebook = parseNotebook(whole);
        const language = languageOf(notebook);
        return {
          format,
          ...base,
          ...(offered === undefined ? {} : { content: { json: notebook } }),
          facts: { cells: notebook.cells.length, ...(language === undefined ? {} : { language }) },
        } as ReadResult;
      }
      const canvas = parseCanvas(whole);
      return {
        format,
        ...base,
        ...(offered === undefined ? {} : { content: { json: canvas } }),
        facts: { nodes: canvas.nodes?.length ?? 0, edges: canvas.edges?.length ?? 0 },
      } as ReadResult;
    } catch (error) {
      const facts =
        format === "ipynb"
          ? { cells: 0, problem: problemOf(error) }
          : { nodes: 0, edges: 0, problem: problemOf(error) };
      return {
        format,
        ...base,
        ...(offered === undefined ? {} : { content: { text: offered } }),
        facts,
      } as ReadResult;
    }
  }

  const problemOf = (error: unknown) =>
    error instanceof Error && error.message !== ""
      ? error.message.slice(0, 200)
      : "not a valid document";

  /** Where the rows of the table being looked at begin: one file, until it changes. */
  const delimiterIn = async (target: string, rel: string, size: number): Promise<string> =>
    sniffDelimiter(
      (await readHead(target, Math.min(size, SNIFF_BYTES))).toString("utf8"),
      delimiterOf(rel) as "," | "\t",
    );

  /** The code that reads a table of the project, for the first cell of a notebook or the first lines of a script. */
  const codeReading = (path: string): Promise<string> =>
    domainAsync(async () => {
      const { target, rel } = confine(path);
      const stat = await lstat(target);
      if (!stat.isFile() || !/\.(csv|tsv)$/i.test(rel))
        throw refusal("rejected", "not a CSV or TSV file");
      const delimiter = await delimiterIn(target, rel, stat.size);
      const sep = delimiter === "," ? "" : `, sep=${JSON.stringify(delimiter)}`;
      // The code runs in the project's folder, so the path is the project's own.
      return `import pandas as pd\n\ndata = pd.read_csv(${JSON.stringify(rel)}${sep})\ndata.head()\n`;
    });

  let rowIndex: Promise<RowIndex & { delimiter: string; revision: string }> | undefined;
  let rowKey = "";

  function rowsIn(target: string, rel: string, { size, mtimeMs, ino }: Stats) {
    const key = `${rel}\0${size}\0${mtimeMs}\0${ino}`;
    if (rowIndex === undefined || rowKey !== key) {
      rowKey = key;
      rowIndex = (async () => {
        const delimiter = await delimiterIn(target, rel, size);
        const [index, revision] = await Promise.all([
          indexRows(target, delimiter),
          sha256OfFile(target),
        ]);
        return { ...index, delimiter, revision };
      })();
      rowIndex.catch(() => {
        rowKey = "";
      });
    }
    return rowIndex;
  }

  /** `files.rows`: a stretch of a table's rows, whatever its size (ADR-0072 decision 9). */
  async function rows(
    params: Methods["files.rows"]["params"],
  ): Promise<Methods["files.rows"]["result"]> {
    if (params.from < 0 || params.count < 1 || params.count > MAX_ROWS)
      throw new InvalidParams(`from must be 0 or more and count between 1 and ${MAX_ROWS}`);
    return domainAsync(async () => {
      const { target, rel } = toRead(params.path);
      const stat = await lstat(target).catch((error: unknown) => {
        if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
        throw error;
      });
      if (!stat.isFile()) throw refusal("rejected", "not a file");
      const index = await rowsIn(target, rel, stat);
      return {
        columns: [...index.columns],
        rows: await readRows(target, index, index.delimiter, params.from, params.count),
        totalRows: index.totalRows,
        delimiter: index.delimiter as "," | "\t" | ";",
        revision: index.revision,
      };
    });
  }

  /**
   * `files.copy`: a copy beside it, or in the folder `to`, under the first free name (`name.ext`, `name-copy.ext`,
   * `name-copy-2.ext`). What a folder has is copied out of turn: a large one does not hold back what is being saved.
   */
  async function copy(
    params: Methods["files.copy"]["params"],
  ): Promise<Methods["files.copy"]["result"]> {
    const { source, ...made } = await copyNamed(params);
    if (source !== undefined)
      await domainAsync(async () => {
        await fillFolder(source, confine(made.path).target).catch((error: unknown) => {
          const name = basename(source);
          throw errno(error) === "ENOSPC"
            ? refusal("rejected", "There is not enough space on the disk.")
            : refusal("rejected", "Something in {name} cannot be read, so it was not copied.", {
                name,
              });
        });
        options.changed([made.path], {});
      });
    return made;
  }

  /** The copy of a file, or the folder that a folder will be copied to, whose name is taken by making it (`source`). */
  function copyNamed(
    params: Methods["files.copy"]["params"],
  ): Promise<Methods["files.copy"]["result"] & { source?: string }> {
    return serial(() =>
      domainAsync(async () => {
        const from = toRead(params.path);
        const kept = isKeptFile(from.rel);
        const { target, rel } = kept ? from : writable(params.path);
        const stat = await lstat(target).catch((error: unknown) => {
          if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
          throw error;
        });
        if (!stat.isFile() && !stat.isDirectory())
          throw refusal("rejected", "only files and folders are copied");
        const beside = kept || !rel.includes("/") ? "" : posix.dirname(rel);
        const dir = params.to === undefined || params.to === "" ? "" : writable(params.to).rel;
        const into = params.to === undefined ? beside : dir;
        if (stat.isDirectory() && (into === rel || into.startsWith(`${rel}/`)))
          throw refusal("rejected", "a folder cannot be copied into itself");
        const folder = into === "" ? "" : `${into}/`;
        const place = join(from.root, into);
        if (!(await lstat(place)).isDirectory()) throw refusal("rejected", "not a folder");
        const own = basename(rel);
        for (const name of [...(kept || into !== beside ? [own] : []), ...copyNames(own)]) {
          const to = join(place, name);
          if (stat.isDirectory()) {
            try {
              await mkdir(to);
            } catch (error) {
              if (errno(error) === "EEXIST") continue;
              throw error;
            }
            return { path: `${folder}${name}`, source: target };
          }
          try {
            await copyFile(target, to, constants.COPYFILE_EXCL);
          } catch (error) {
            if (errno(error) === "EEXIST") continue;
            throw error;
          }
          // The copy of a file that is read-only on disk is the person's to change.
          await chmod(to, stat.mode | 0o200);
          const path = `${folder}${name}`;
          const revision = await sha256OfFile(to);
          announce({ [path]: revision });
          return { path, revision };
        }
        throw refusal("rejected", "there are too many copies of this file");
      }),
    );
  }

  /** `files.write`: replace an existing file at the revision the person read. All of it in its turn: two saves keep their order. */
  function write(
    params: Methods["files.write"]["params"],
  ): Promise<Methods["files.write"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = writable(params.path);
        // Looked at before the format is trusted: a symlink or a directory is refused whatever its name.
        const head = await lstat(target).catch((error: unknown) => {
          if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
          throw error;
        });
        if (!head.isFile()) throw refusal("rejected", "not a file");
        const format = formatOf(rel);
        const limit = WRITE_LIMITS[format] ?? DEFAULT_WRITE_LIMIT;
        const bytes = bytesOf(
          format,
          params,
          undefined,
          params.encoding ??
            (params.json === undefined ? await encodingOf(target, limit) : "utf-8"),
        );
        return replaceAt({
          rel,
          target,
          bytes,
          baseRevision: params.baseRevision,
          limit,
          tooLarge: () => refusal("rejected", "content too large"),
        });
      }),
    );
  }

  /** `files.create`: a new file, parents included; an existing path is refused. */
  function create(
    params: Methods["files.create"]["params"],
  ): Promise<Methods["files.create"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = writableNew(params.path);
        const format = formatOf(rel);
        const bytes = bytesOf(format, params, () => newText(rel));
        if (bytes.length > (WRITE_LIMITS[format] ?? DEFAULT_WRITE_LIMIT))
          throw refusal("rejected", "content too large");
        await writeNew(target, bytes);
        const revision = revisionOf(bytes);
        if (bytes.length > 0) void options.history?.wrote(rel, undefined, bytes);
        announce({ [rel]: revision });
        return { revision };
      }),
    );
  }

  /** A new file of bytes the application itself made (the picture of a chart); an existing path is refused. */
  function createBytes(path: string, bytes: Buffer): Promise<{ revision: string }> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = writableNew(path);
        await writeNew(target, bytes);
        const revision = revisionOf(bytes);
        announce({ [rel]: revision });
        return { revision };
      }),
    );
  }

  /**
   * Takes a file that was written beside its place. Of what is there, the same bytes are left, and only those of `over` are
   * replaced: it answers whether the file is there now as it came.
   */
  function receive(
    path: string,
    from: string,
    revision: string,
    over: string | undefined,
  ): Promise<boolean> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = writableNew(path);
        try {
          await link(from, target);
        } catch (error) {
          if (errno(error) !== "EEXIST") throw error;
          if (!(await lstat(target)).isFile()) return false;
          const now = await sha256OfFile(target);
          if (now === revision) return true;
          if (now !== over) return false;
          changeable(rel);
          await renameFn(from, target);
        }
        announce({ [rel]: revision });
        return true;
      }),
    );
  }

  /**
   * A new file under the first name that is free: `nameOf(1)`, `nameOf(2)`, … What exists, or appears meanwhile, is
   * never overwritten. `otherwise` is what is said when none can be made.
   */
  async function createFree(
    nameOf: (number: number) => string,
    content: { readonly text?: string; readonly json?: unknown },
    otherwise: () => MethodError,
  ): Promise<{ path: string; revision: string }> {
    for (let number = 1; number <= MAX_FREE_NAMES; number++) {
      const path = nameOf(number);
      try {
        const { revision } = await create({ path, ...content });
        return { path, revision };
      } catch (error) {
        if (error instanceof MethodError && error.message === "already exists") continue;
        throw otherwise();
      }
    }
    throw otherwise();
  }

  /** `files.mkdir`: a new folder, parents included; an existing path (file or folder) is refused. */
  function makeFolder(
    params: Methods["files.mkdir"]["params"],
  ): Promise<Methods["files.mkdir"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = writableNew(params.path);
        const exists = await lstat(target).then(
          () => true,
          (error: unknown) => {
            if (errno(error) === "ENOENT") return false;
            if (errno(error) === "ENOTDIR")
              throw refusal("rejected", "a parent of the path is not a folder");
            throw error;
          },
        );
        if (exists) throw refusal("rejected", "already exists");
        try {
          await mkdir(target, { recursive: true });
        } catch (error) {
          if (errno(error) === "ENOTDIR" || errno(error) === "EEXIST")
            throw refusal("rejected", "a parent of the path is not a folder");
          throw error;
        }
        options.changed([rel], {});
        return {};
      }),
    );
  }

  /** `files.rename`: move a file or a folder; an existing target is never replaced. */
  function renamePath(
    params: Methods["files.rename"]["params"],
  ): Promise<Methods["files.rename"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const from = writable(params.from);
        unlocked(from.rel);
        const to = writableNew(params.to);
        const source = await lstat(from.target).catch((error: unknown) => {
          if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
          throw error;
        });
        if (!source.isFile() && !source.isDirectory())
          throw refusal("rejected", "only files and folders are renamed");
        if (to.rel === from.rel || to.rel.startsWith(`${from.rel}/`))
          throw refusal("rejected", "a folder cannot move into itself");
        if (
          await lstat(to.target).then(
            () => true,
            () => false,
          )
        )
          throw refusal("rejected", "already exists");
        try {
          await mkdir(dirname(to.target), { recursive: true });
        } catch (error) {
          if (errno(error) === "ENOTDIR" || errno(error) === "EEXIST")
            throw refusal("rejected", "a parent of the path is not a folder");
          throw error;
        }
        let revisions: Record<string, string> = {};
        if (source.isFile()) {
          // Linked, then the old name removed: the target can never replace a file that appeared meanwhile.
          try {
            await link(from.target, to.target);
          } catch (error) {
            if (errno(error) === "EEXIST") throw refusal("rejected", "already exists");
            throw error;
          }
          await unlink(from.target);
          revisions = { [to.rel]: await sha256OfFile(to.target) };
        } else {
          await renameFn(from.target, to.target);
          for (const path of await filesUnder(to.target, to.rel))
            revisions[path.rel] = await sha256OfFile(path.target);
        }
        void options.history?.moved(from.rel, to.rel);
        options.originals?.moved(from.rel, to.rel);
        options.cameFrom?.moved(from.rel, to.rel);
        options.columns?.moved(from.rel, to.rel);
        announce({ [from.rel]: ABSENT, ...revisions });
        return {};
      }),
    );
  }

  async function filesUnder(dir: string, rel: string): Promise<{ rel: string; target: string }[]> {
    const found: { rel: string; target: string }[] = [];
    for (const dirent of await readdir(dir, { withFileTypes: true })) {
      const path = `${rel}/${dirent.name}`;
      const target = `${dir}${sep}${dirent.name}`;
      if (dirent.isDirectory()) found.push(...(await filesUnder(target, path)));
      else if (dirent.isFile()) found.push({ rel: path, target });
    }
    return found;
  }

  /** `files.delete`: a file at the revision the person saw, or a folder with what it has. */
  function remove(
    params: Methods["files.delete"]["params"],
  ): Promise<Methods["files.delete"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = writable(params.path);
        changeable(rel);
        const stat = await lstat(target).catch((error: unknown) => {
          if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
          throw error;
        });
        if (stat.isDirectory()) {
          const inside = (await filesUnder(target, rel)).map((file) => file.rel);
          for (const path of inside) {
            if (options.locked?.(path)) throw reviewCopy();
            if (options.originals?.of(path) !== undefined)
              throw refusal(
                "rejected",
                "It has {path}, which is kept as it came, so nothing was deleted.",
                { path },
              );
          }
          await discard(target, params.forGood);
          options.cameFrom?.gone(rel);
          announce(Object.fromEntries([rel, ...inside].map((path) => [path, ABSENT])));
          return {};
        }
        if (!stat.isFile()) throw refusal("rejected", "only files and folders are deleted");
        if (params.revision === undefined)
          throw new InvalidParams("a file is deleted at a revision: give `revision`");
        const current = await sha256OfFile(target);
        if (current !== params.revision)
          throw refusal("conflict", "the file changed since it was read", undefined, {
            revision: current,
          });
        await discard(target, params.forGood);
        options.cameFrom?.gone(rel);
        announce({ [rel]: ABSENT });
        return {};
      }),
    );
  }

  return {
    read,
    rows,
    copy,
    write,
    create,
    createFree,
    createBytes,
    /** Where a new file of this path goes. */
    placeOf: writableNew,
    receive,
    codeReading,
    mkdir: makeFolder,
    rename: renamePath,
    delete: remove,
    commit,
    /** `text` as the file at `target` is written now, for a save that ends in `commit`. */
    bytesFor: async (target: string, text: string, limit: number): Promise<Buffer> =>
      bytesIn(text, await encodingOf(target, limit)),
    writeNew,
    announce: (path: string, revision: string) => announce({ [path]: revision }),
    noticed,
    revisionOf,
  };
}

export type DocumentService = ReturnType<typeof createDocumentService>;
