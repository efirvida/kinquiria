/** Folder PDFs enter through CSL ingestion and the existing conservative admission path. */
import { basename, extname, join } from "node:path";
import { ingestCslJson } from "./adapters.js";
import { admitImport, Counters, IMPORT_DIRECTORY, idsOnDisk } from "./admission.js";
import { MAX_ASSET_BYTES, sha256Bytes, storeAsset } from "./assets.js";
import { loadCatalogState, loadLibraryState } from "./catalog.js";
import { attachFullText } from "./fulltext.js";
import { normalizeIdentifier } from "./normalize.js";

export interface FolderImportDeps {
  /** Relative file paths, recursively enumerated; no symlink traversal. */
  readonly listFiles: (folder: string) => Promise<readonly string[]>;
  readonly readFile: (path: string) => Promise<Uint8Array>;
  readonly pdfText: (bytes: Uint8Array) => Promise<{
    readonly firstPagesText: string;
    readonly header?: {
      readonly title?: string;
      readonly doi?: string;
      readonly authors?: readonly string[];
      readonly year?: string;
    };
  }>;
  /** CSL-JSON fields, not a provider's raw wire format. Missing/offline is a degraded result. */
  readonly resolveDoi: (doi: string) => Promise<Record<string, unknown> | undefined>;
}

export const FOLDER_IMPORT_STATUSES = [
  "identified",
  "identified_from_header",
  "ambiguous",
  "unidentified",
  "failed",
  "skipped_known",
] as const;
export type FolderImportStatus = (typeof FOLDER_IMPORT_STATUSES)[number];
export interface FolderImportFile {
  readonly path: string;
  readonly status: FolderImportStatus;
  readonly sourceId?: string;
  readonly reason: string;
}
export interface FolderImportReport {
  readonly counts: Record<FolderImportStatus, number>;
  readonly files: readonly FolderImportFile[];
  /** Listed files that are not PDFs; they are never read, so nothing is silently dropped. */
  readonly nonPdf: number;
  /** True when the signal stopped the run before every PDF was reached. */
  readonly cancelled: boolean;
}
export interface FolderImportStartEvent {
  readonly total: number;
  readonly nonPdf: number;
}
export interface FolderImportFileEvent {
  /** 1-based position among the PDFs after filtering. */
  readonly index: number;
  readonly total: number;
  readonly file: FolderImportFile;
  /** A copy of the running counts. */
  readonly counts: Record<FolderImportStatus, number>;
}

/** External file reads, extraction and lookup are injected; canonical writes use library APIs only. */
export async function importPdfFolder(input: {
  readonly folder: string;
  readonly root: string;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
  readonly deps: FolderImportDeps;
  readonly onStart?: (event: FolderImportStartEvent) => void;
  readonly onFile?: (event: FolderImportFileEvent) => void;
  /** Checked between files only; a file in flight always finishes. Re-running resumes via hashes. */
  readonly signal?: AbortSignal;
}): Promise<FolderImportReport> {
  const { root, deps } = input;
  const counts: Record<FolderImportStatus, number> = {
    identified: 0,
    identified_from_header: 0,
    ambiguous: 0,
    unidentified: 0,
    failed: 0,
    skipped_known: 0,
  };
  const files: FolderImportFile[] = [];
  const known = new Map(
    loadCatalogState(root).state.assets.map((asset) => [asset.byteHash, asset.sourceVersionId]),
  );
  const counters = new Counters();
  counters.seed("I", idsOnDisk(root, IMPORT_DIRECTORY));
  const listed = await deps.listFiles(input.folder);
  const paths = [...listed].filter((path) => extname(path).toLowerCase() === ".pdf").sort();
  const nonPdf = listed.length - paths.length;
  input.onStart?.({ total: paths.length, nonPdf });
  let cancelled = false;
  for (const [position, path] of paths.entries()) {
    if (input.signal?.aborted) {
      cancelled = true;
      break;
    }
    let sourceId: string | undefined;
    let result: FolderImportFile;
    try {
      const bytes = await deps.readFile(join(input.folder, path));
      const hash = sha256Bytes(bytes);
      if (known.has(hash)) {
        const state = loadCatalogState(root).state;
        sourceId = state.versions.find((version) => version.id === known.get(hash))?.sourceId;
        result = {
          path,
          status: "skipped_known",
          ...(sourceId ? { sourceId } : {}),
          reason: "PDF content hash already exists as a library asset",
        };
      } else {
        if (bytes.byteLength > MAX_ASSET_BYTES) throw new Error("PDF exceeds asset byte limit");
        if (Buffer.from(bytes).subarray(0, 5).toString() !== "%PDF-") throw new Error("not a PDF");
        let extracted: Awaited<ReturnType<FolderImportDeps["pdfText"]>> = { firstPagesText: "" };
        let degradation = "";
        try {
          extracted = await deps.pdfText(bytes);
        } catch {
          degradation = "PDF text extraction unavailable; ";
        }
        const candidate =
          extracted.header?.doi ?? extracted.firstPagesText.match(/10\.\d{4,9}\/[^\s<>"']+/i)?.[0];
        const doi =
          candidate === undefined
            ? undefined
            : normalizeIdentifier("doi", candidate.replace(/[.,;:]+$/, ""))?.value;
        let resolved: Record<string, unknown> | undefined;
        if (doi !== undefined) {
          try {
            resolved = await deps.resolveDoi(doi);
          } catch {
            /* Offline is not a failed PDF. */
          }
          if (!resolved || typeof resolved.title !== "string" || !resolved.title.trim()) {
            resolved = undefined;
            degradation += `DOI ${doi} could not be resolved; `;
          }
        }
        const header = extracted.header;
        const hasHeader = Boolean(header?.title?.trim());
        const status = resolved
          ? "identified"
          : hasHeader
            ? "identified_from_header"
            : "unidentified";
        const note =
          status === "unidentified" ? `unidentified PDF: ${path}` : `PDF imported from ${path}`;
        const payload = JSON.stringify([
          resolved
            ? { ...resolved, DOI: doi, note }
            : {
                type: "document",
                title: hasHeader ? header?.title : basename(path, extname(path)),
                author: (header?.authors ?? []).map((literal) => ({ literal })),
                ...(header?.year ? { issued: { "date-parts": [[Number(header.year)]] } } : {}),
                note,
              },
        ]);
        const ingested = ingestCslJson(payload, { inputName: path });
        const admitted = await admitImport({
          root,
          importId: counters.next("I"),
          format: ingested.format,
          adapterVersion: ingested.adapterVersion,
          payloadHash: ingested.payloadHash,
          inputName: path,
          entries: ingested.entries,
          state: loadLibraryState(root),
          policy: { admitWithoutIdentifier: true },
          actor: input.actor,
          ts: input.ts,
        });
        const entry = admitted.entries[0];
        if (!admitted.accepted || entry?.action === "pending" || !entry?.sourceId) {
          result = {
            path,
            status: "ambiguous",
            reason: `${degradation}${entry?.reason ?? (admitted.problems.join("; ") || "admission did not produce a source")}`,
          };
        } else {
          sourceId = entry.sourceId;
          const stored = storeAsset(root, bytes);
          const attached = await attachFullText({
            root,
            sourceId,
            versionKind: "other",
            acquired: {
              byteHash: stored.byteHash,
              bytes: stored.bytes,
              mediaType: "application/pdf",
              retrievedFrom: path,
              retrievedAt: input.ts,
            },
            actor: input.actor,
            ts: input.ts,
          });
          if (!attached.accepted) throw new Error(attached.problems.join("; "));
          known.set(hash, attached.versionId ?? "");
          result = {
            path,
            status,
            sourceId,
            reason: `${degradation}${note}${attached.text.status === "not_extracted" ? `; text not extracted: ${attached.text.reason}` : ""}`,
          };
        }
      }
    } catch (error) {
      result = {
        path,
        status: "failed",
        ...(sourceId ? { sourceId } : {}),
        reason: (error as Error).message,
      };
    }
    counts[result.status]++;
    files.push(result);
    input.onFile?.({
      index: position + 1,
      total: paths.length,
      file: result,
      counts: { ...counts },
    });
  }
  return { counts, files, nonPdf, cancelled };
}
