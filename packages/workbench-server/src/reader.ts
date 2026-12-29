/**
 * The PDF reader's server side (ADR-0056): find the PDF a person means, in the library or in the
 * project, and hand its bytes to the renderer in bounded chunks. Paths go through the harness's
 * `workspacePath`, the same confinement as `files.read`; a reference goes through the library the
 * project reads. Nothing here needs a model or a network.
 */
import { randomUUID } from "node:crypto";
import { type FileHandle, open, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { registerPdfExtractor, workspacePath } from "@kinquiria/harness";
import {
  ASSET_MEDIA_TYPE,
  assetPath,
  attachFullText,
  INBOX_DIRECTORY,
  inboxRecord,
  LibraryCatalog,
  parseQualifiedRef,
  readAsset,
  storeAsset,
} from "@kinquiria/library";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import { sha256OfFile } from "./file-io.js";
import type { Methods } from "./methods.js";
import { readPrinted } from "./printed.js";
import { READER_INBOX_PATH, READER_MAX_CHUNK } from "./reader-methods.js";
import { createReaderObjects, type StoredStructure } from "./reader-objects.js";
import type { createScanText, ScannedPdf } from "./scan-text.js";
import { readRange } from "./stream.js";

const MAX_HANDLES = 16;
/** Where the library keeps asset bytes, under a library's root (library/src/assets.ts). */
const HASH = /^sha256:([0-9a-f]{64})$/;

export interface ReaderServiceOptions {
  readonly projectDir: string;
  /** The folder and read-only flag of a library on the project's path; throws when it is unavailable. */
  target(libraryId: string): { root: string; readOnly: boolean };
  /** The title of a reference, when the library knows it. */
  title(qualifiedRef: string): string | undefined;
  /** What reads the pages of a scan. */
  readonly scans: ReturnType<typeof createScanText>;
  /** A reference has something new: its library is read again. */
  changed(libraryId: string): void;
  readonly now: () => Date;
}

interface Stored {
  readonly root: string;
  readonly pdfHash: string;
  readonly libraryId: string;
  readonly sourceId: string;
  readonly readOnly: boolean;
}

interface Opened {
  readonly target: string;
  readonly byteHash: string;
  readonly bytes: number;
  readonly mtimeMs: number;
  /** Where a library reference keeps structure derived from this PDF. */
  readonly stored?: Stored;
  file?: FileHandle;
}

/** The path of a stored asset under a library root. */
export function assetFile(root: string, byteHash: string): string {
  if (!HASH.test(byteHash)) throw new InvalidParams("params.byteHash: expected sha256:<64 hex>");
  return assetPath(root, byteHash);
}

async function startsWithPdf(target: string): Promise<boolean> {
  const handle = await open(target, "r");
  try {
    const head = Buffer.alloc(5);
    const { bytesRead } = await handle.read(head, 0, 5, 0);
    return bytesRead === 5 && head.toString("latin1") === "%PDF-";
  } finally {
    await handle.close();
  }
}

/** The PDFs of a reference, the newest one first; not what was made from them. */
const pdfsOf = (catalog: LibraryCatalog, sourceId: string) => {
  const versions = new Set(catalog.versionsOf(sourceId).map((v) => v.id));
  return [...catalog.state.assets]
    .reverse()
    .filter(
      (a) =>
        versions.has(a.sourceVersionId) &&
        a.derivedFrom === undefined &&
        a.mediaType === ASSET_MEDIA_TYPE.pdf,
    );
};
/** The file of the newest one. */
export function newestPdf(
  root: string,
  catalog: LibraryCatalog,
  sourceId: string,
): string | undefined {
  const [newest] = pdfsOf(catalog, sourceId);
  return newest === undefined ? undefined : assetFile(root, newest.byteHash);
}

export function createReaderService(
  options: ReaderServiceOptions,
  readerObjectsOptions: Parameters<typeof createReaderObjects>[0] = {},
) {
  const handles = new Map<string, Opened>();
  const hashes = new Map<string, string>();

  function opened(handle: string): Opened {
    const entry = handles.get(handle);
    if (entry === undefined) throw refusal("not_found", "the PDF is not open (open it again)");
    return entry;
  }

  const forget = async (id: string) => {
    const entry = handles.get(id);
    handles.delete(id);
    await entry?.file?.close().catch(() => undefined);
  };

  /** The library file of a reference: the named PDF, or its newest. */
  function inLibrary(qualifiedRef: string, byteHash: string | undefined) {
    let ref: ReturnType<typeof parseQualifiedRef>;
    try {
      ref = parseQualifiedRef(qualifiedRef);
    } catch {
      throw new InvalidParams("params.qualifiedRef: expected <library>:<source>");
    }
    const { root, readOnly } = options.target(ref.libraryId);
    const catalog = LibraryCatalog.open(root);
    if (catalog.source(ref.sourceId) === undefined)
      throw refusal("not_found", "unknown source: {ref}", { ref: qualifiedRef });
    const pdfs = pdfsOf(catalog, ref.sourceId);
    const chosen = byteHash === undefined ? pdfs[0] : pdfs.find((a) => a.byteHash === byteHash);
    if (chosen === undefined)
      throw byteHash === undefined
        ? refusal("not_found", "this reference has no PDF attached")
        : refusal("not_found", "that PDF is not attached to this reference");
    return {
      target: assetFile(root, chosen.byteHash),
      name: ref.sourceId,
      stored: { root, pdfHash: chosen.byteHash, readOnly, ...ref },
    };
  }

  function inProject(path: string) {
    let target: string;
    try {
      target = workspacePath(options.projectDir, path);
    } catch {
      throw refusal("rejected", "that path is outside the project");
    }
    return { target, name: basename(target) };
  }

  /** The PDF copy a waiting document holds in the project's imports folder. */
  function inInbox(id: string) {
    const record = inboxRecord(options.projectDir, id);
    if (record === undefined) throw refusal("not_found", "unknown document: {id}", { id });
    const asset = record.document.asset;
    if (asset === undefined || asset.mediaType !== ASSET_MEDIA_TYPE.pdf)
      throw refusal("not_found", "this document has no PDF attached");
    return {
      target: assetFile(join(options.projectDir, INBOX_DIRECTORY), asset.byteHash),
      name: basename(record.document.source),
    };
  }

  async function openPdf(params: Methods["reader.open"]["params"]) {
    if ((params.qualifiedRef === undefined) === (params.path === undefined))
      throw new InvalidParams("params: give either qualifiedRef or path");
    if (params.path !== undefined && params.byteHash !== undefined)
      throw new InvalidParams("params.byteHash: only a reference holds several files");
    const waiting = params.path === undefined ? null : READER_INBOX_PATH.exec(params.path);
    const found =
      waiting?.[1] !== undefined
        ? inInbox(waiting[1])
        : params.qualifiedRef === undefined
          ? inProject(params.path as string)
          : inLibrary(params.qualifiedRef, params.byteHash);
    const info = await stat(found.target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR")
        throw refusal("not_found", "the PDF is not there (the file was moved or deleted)");
      throw error;
    });
    if (!info.isFile()) throw refusal("rejected", "not a file");
    if (!(await startsWithPdf(found.target))) throw refusal("rejected", "this file is not a PDF");
    const key = `${found.target}\0${info.size}\0${info.mtimeMs}`;
    let byteHash = hashes.get(key);
    if (byteHash === undefined) {
      byteHash = await sha256OfFile(found.target);
      if (hashes.size > 64) hashes.clear();
      hashes.set(key, byteHash);
    }
    if (params.qualifiedRef !== undefined || waiting !== null) {
      // A stored asset is named by its hash: a file that no longer matches is refused, not served.
      const named = HASH.exec(byteHash)?.[1];
      if (named !== undefined && !found.target.endsWith(named))
        throw refusal("rejected", "the stored PDF no longer matches its hash");
    }
    while (handles.size >= MAX_HANDLES) {
      const oldest = handles.keys().next().value;
      if (oldest === undefined) break;
      await forget(oldest);
    }
    const stored = "stored" in found ? (found.stored as Opened["stored"]) : undefined;
    const handle = randomUUID();
    handles.set(handle, {
      target: found.target,
      byteHash,
      bytes: info.size,
      mtimeMs: info.mtimeMs,
      ...(stored === undefined ? {} : { stored }),
    });
    const title =
      params.qualifiedRef === undefined ? undefined : options.title(params.qualifiedRef);
    return {
      handle,
      byteHash,
      bytes: info.size,
      name: found.name,
      ...(title === undefined ? {} : { title }),
      ...((await options.scans.wasRead(scanned(handle))) ? { scanRead: true as const } : {}),
    };
  }

  async function readChunk(params: Methods["reader.read"]["params"]) {
    const entry = opened(params.handle);
    if (params.offset < 0 || params.length < 1 || params.length > READER_MAX_CHUNK)
      throw new InvalidParams(`params.length: between 1 and ${READER_MAX_CHUNK}`);
    if (params.offset >= entry.bytes) return { offset: params.offset, length: 0, data: "" };
    const info = await stat(entry.target).catch(() => undefined);
    if (info === undefined || info.size !== entry.bytes || info.mtimeMs !== entry.mtimeMs) {
      await forget(params.handle);
      throw refusal("rejected", "the file changed; open it again");
    }
    entry.file ??= await open(entry.target, "r");
    const length = Math.min(params.length, entry.bytes - params.offset);
    // The same ranged read the byte stream (`files.stream`) serves its answers with.
    const bytes = await readRange(entry.file, params.offset, length);
    return { offset: params.offset, length: bytes.length, data: bytes.toString("base64") };
  }

  const objectsEngine = createReaderObjects(readerObjectsOptions);

  const derivedFrom = ({ root, pdfHash }: Stored) =>
    LibraryCatalog.open(root).state.assets.filter((asset) => asset.derivedFrom === pdfHash);

  /** The open PDF as what reads scans takes it: a reference of a library that can be written keeps the text itself. */
  function scanned(handle: string): ScannedPdf {
    const { target, byteHash, stored } = opened(handle);
    return {
      target,
      byteHash,
      stored() {
        if (stored === undefined) return undefined;
        const last = derivedFrom(stored).findLast(
          ({ mediaType }) => mediaType === ASSET_MEDIA_TYPE.pdfOcr,
        );
        return last === undefined ? undefined : readAsset(stored.root, last.byteHash);
      },
      async keep(bytes, extractor) {
        if (stored === undefined || stored.readOnly) return false;
        const at = options.now().toISOString();
        const kept = storeAsset(stored.root, bytes);
        const restore = registerPdfExtractor();
        try {
          const attached = await attachFullText({
            root: stored.root,
            sourceId: stored.sourceId,
            versionKind: "publication",
            acquired: {
              byteHash: kept.byteHash,
              bytes: kept.bytes,
              mediaType: ASSET_MEDIA_TYPE.pdfOcr,
              derivedFrom: byteHash,
              extractor,
              retrievedAt: at,
            },
            actor: { id: "app:reader" },
            ts: at,
          });
          if (!attached.accepted) throw new Error(attached.problems.join("; "));
        } finally {
          restore();
        }
        options.changed(stored.libraryId);
        return true;
      },
    };
  }

  /** Structure a library kept for this PDF: GROBID's TEI first (it knows formulas), then a stored layout. */
  function storedOf(entry: Opened): StoredStructure[] {
    if (entry.stored === undefined) return [];
    const { root } = entry.stored;
    const derived = derivedFrom(entry.stored);
    const pick = (mediaType: string, kind: StoredStructure["kind"]) =>
      derived
        .filter((a) => a.mediaType === mediaType)
        .reverse()
        .map((a) => ({
          kind,
          extractor: a.extractor ?? mediaType,
          get bytes() {
            return readAsset(root, a.byteHash);
          },
        }));
    return [...pick(ASSET_MEDIA_TYPE.tei, "tei"), ...pick(ASSET_MEDIA_TYPE.pdfLayout, "layout")];
  }

  async function objectsOf(params: Methods["reader.objects"]["params"]) {
    const entry = opened(params.handle);
    return objectsEngine.objects(
      entry.byteHash,
      () => readFile(entry.target),
      () => storedOf(entry),
    );
  }

  async function extract(params: Methods["reader.extract"]["params"]) {
    const { handle, as, ...box } = params;
    const entry = opened(handle);
    if (box.width <= 0 || box.height <= 0) throw new InvalidParams("params: expected a box");
    return readPrinted(await readFile(entry.target), box, as);
  }

  return {
    extract: (params: Methods["reader.extract"]["params"]) => domainAsync(() => extract(params)),
    objects: (params: Methods["reader.objects"]["params"]) => domainAsync(() => objectsOf(params)),
    open: (params: Methods["reader.open"]["params"]) => domainAsync(() => openPdf(params)),
    read: (params: Methods["reader.read"]["params"]) => domainAsync(() => readChunk(params)),
    scan: (params: Methods["reader.scan"]["params"]) =>
      domainAsync(async () => options.scans.status(scanned(params.handle))),
    readScan: ({ handle, ...how }: Methods["reader.scan.read"]["params"]) =>
      domainAsync(async () => options.scans.start(scanned(handle), how)),
    stopScan: ({ handle }: Methods["reader.scan.stop"]["params"]) =>
      domainAsync(async () => {
        options.scans.stop(opened(handle).byteHash);
        return {};
      }),
    scanPage: ({ handle, page }: Methods["reader.scan.page"]["params"]) =>
      domainAsync(async () => options.scans.page(scanned(handle), page)),
    async close() {
      await options.scans.close();
      for (const id of [...handles.keys()]) await forget(id);
    },
  };
}
