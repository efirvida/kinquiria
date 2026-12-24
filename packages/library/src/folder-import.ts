/** Folder PDFs enter through CSL ingestion and the existing conservative admission path. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { ACTIVITY_KIND, EVENT_SCHEMA_VERSION, EVENT_TYPE } from "@kinquiria/core";
import {
  CANONICALIZATION_VERSION,
  canonicalJson,
  FileLedger,
  sha256Hex,
  TRANSACTION_PHASE,
  type TransactionRecord,
} from "@kinquiria/ledger";
import { ingestCslJson } from "./adapters.js";
import { admitImport, asBytes, Counters, IMPORT_DIRECTORY, idsOnDisk } from "./admission.js";
import { MAX_ASSET_BYTES, sha256Bytes, storeAsset } from "./assets.js";
import { loadCatalogState, loadLibraryState } from "./catalog.js";
import { attachFullText } from "./fulltext.js";
import type { IngestedEntry } from "./ingest.js";
import { normalizeIdentifier } from "./normalize.js";
import type { SourceEditField } from "./source-edits.js";

export interface FolderImportDeps {
  /** Relative file paths, recursively enumerated; no symlink traversal. */
  readonly listFiles: (folder: string) => Promise<readonly string[]>;
  readonly readFile: (path: string) => Promise<Uint8Array>;
  readonly pdfText: (bytes: Uint8Array) => Promise<{
    readonly firstPagesText: string;
    /** The first heading of the first page that could be the title. It is only something to look for, never the title. */
    readonly heading?: string;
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
  /** The import record the file was admitted under (absent for a file that was not admitted). */
  readonly importId?: string;
  /** An `ambiguous` file: the pending record holding its candidates (`folderImportCandidates`). */
  readonly pendingId?: string;
  readonly reason: string;
}
export interface FolderImportReport {
  readonly counts: Record<FolderImportStatus, number>;
  readonly files: readonly FolderImportFile[];
  /** Listed files that are not PDFs; they are never read, so nothing is silently dropped. */
  readonly nonPdf: number;
  /** Their paths inside the folder, in order. */
  readonly leftOut: readonly string[];
  /** True when the signal stopped the run before every PDF was reached. */
  readonly cancelled: boolean;
}
export interface FolderImportStartEvent {
  readonly total: number;
  readonly nonPdf: number;
}
/** Sent before a file is read, so progress can name the file being read (and survive a reload). */
export interface FolderImportReadingEvent {
  /** 1-based position among the PDFs after filtering. */
  readonly index: number;
  readonly total: number;
  readonly path: string;
}
export interface FolderImportFileEvent {
  /** 1-based position among the PDFs after filtering. */
  readonly index: number;
  readonly total: number;
  readonly file: FolderImportFile;
  /** A copy of the running counts. */
  readonly counts: Record<FolderImportStatus, number>;
}

/**
 * A PDF handed over instead of being admitted (S14): what was read from the file, and the file itself.
 * `entry` holds only what the file or its resolved record says; nothing is invented from its name.
 */
export interface FolderImportIntake {
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly status: FolderImportStatus;
  readonly entry: IngestedEntry;
  /** What may be its title, when the file does not say one (`pdfText`). */
  readonly heading?: string;
  readonly adapterVersion: string;
  readonly payloadHash: string;
}

/** External file reads, extraction and lookup are injected; canonical writes use library APIs only. */
export async function importPdfFolder(input: {
  readonly folder: string;
  readonly root: string;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
  readonly deps: FolderImportDeps;
  readonly onStart?: (event: FolderImportStartEvent) => void;
  readonly onReading?: (event: FolderImportReadingEvent) => void;
  readonly onFile?: (event: FolderImportFileEvent) => void;
  /** Checked between files only; a file in flight always finishes. Re-running resumes via hashes. */
  readonly signal?: AbortSignal;
  /**
   * When set, each PDF is handed here instead of being admitted: no source, asset or import is written
   * to the library. The file's status is still reported, and its file is not attached anywhere.
   */
  readonly intake?: (document: FolderImportIntake) => void | Promise<void>;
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
  const leftOut = [...listed].filter((path) => extname(path).toLowerCase() !== ".pdf").sort();
  const nonPdf = leftOut.length;
  input.onStart?.({ total: paths.length, nonPdf });
  let cancelled = false;
  for (const [position, path] of paths.entries()) {
    if (input.signal?.aborted) {
      cancelled = true;
      break;
    }
    let sourceId: string | undefined;
    let result: FolderImportFile;
    input.onReading?.({ index: position + 1, total: paths.length, path });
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
        const note = fileNote(status === "unidentified", path);
        // An unresolved file keeps what its own text said: the DOI read from it, the header title.
        const payload = JSON.stringify([
          resolved
            ? { ...resolved, DOI: doi, note }
            : {
                type: "document",
                title: hasHeader ? header?.title : basename(path, extname(path)),
                author: (header?.authors ?? []).map((literal) => ({ literal })),
                ...(header?.year ? { issued: { "date-parts": [[Number(header.year)]] } } : {}),
                ...(doi === undefined ? {} : { DOI: doi }),
                note,
              },
        ]);
        if (input.intake !== undefined) {
          // S14: the file is handed over, not admitted. What it says is read as it is: no title is invented
          // from its file name, so a file that said nothing stays untitled for a person to fill in. The note
          // is kept in the entry's raw text, as an admitted file keeps it, so a promoted file still reads as
          // unidentified when a person types its identification.
          const read = ingestCslJson(
            JSON.stringify([
              resolved
                ? { ...resolved, DOI: doi, note }
                : {
                    type: "document",
                    ...(hasHeader ? { title: header?.title } : {}),
                    author: (header?.authors ?? []).map((literal) => ({ literal })),
                    ...(header?.year ? { issued: { "date-parts": [[Number(header.year)]] } } : {}),
                    ...(doi === undefined ? {} : { DOI: doi }),
                    note,
                  },
            ]),
            { inputName: path },
          );
          const [readEntry] = read.entries;
          if (readEntry === undefined) throw new Error("the file's text held no entry");
          await input.intake({
            path,
            bytes,
            status,
            entry: readEntry,
            ...(extracted.heading === undefined ? {} : { heading: extracted.heading }),
            adapterVersion: read.adapterVersion,
            payloadHash: read.payloadHash,
          });
          result = { path, status, reason: `${degradation}${note}` };
        } else {
          const ingested = ingestCslJson(payload, { inputName: path });
          const importId = counters.next("I");
          const admitted = await admitImport({
            root,
            importId,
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
              ...(entry?.pendingId ? { pendingId: entry.pendingId } : {}),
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
              importId,
              reason: `${degradation}${note}${attached.text.status === "not_extracted" ? `; text not extracted: ${attached.text.reason}` : ""}`,
            };
          }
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
  return { counts, files, nonPdf, leftOut, cancelled };
}

// ------------------------------------------------------------------ people's decisions (#209)

/** Where a person's decisions about folder-import files live. Append-only, one record each. */
export const FOLDER_IMPORT_ACTION_DIRECTORY = "library/folder-import-actions";

export type FolderImportActionKind = "pick-candidate" | "keep-as-new" | "typed-identification";

/** One decision a person took about one file. Never edited; a later decision is a later record. */
export interface FolderImportActionRecord {
  readonly recordVersion: 1;
  readonly id: string;
  readonly kind: FolderImportActionKind;
  readonly path: string;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
  /** The decision is a person's, never the importer's. */
  readonly decidedBy: "person";
  /** The ambiguous file's pending record and the import it came from. */
  readonly pendingId?: string;
  readonly importId?: string;
  /** The source the file was attached to (pick), created (keep) or identified (typed). */
  readonly sourceId?: string;
  /** Typed identification: the DOI normalized, as typed, and the typed title. */
  readonly doi?: string;
  readonly typedDoi?: string;
  readonly title?: string;
  /** A typed value is stored unresolved: resolving it needs a network and a grant (M10). */
  readonly resolved?: false;
}

export interface FolderImportActionOutcome {
  readonly accepted: boolean;
  readonly actionId?: string;
  /** The source the file now belongs to. */
  readonly sourceId?: string;
  readonly problems: readonly string[];
}

export interface FolderImportCandidate {
  readonly sourceId: string;
  readonly title: string;
  readonly doi?: string;
  readonly year?: string;
  readonly authors: readonly string[];
}

export interface FolderImportCandidates {
  readonly pendingId: string;
  readonly importId: string;
  readonly reason: string;
  readonly detail?: string;
  readonly candidates: readonly FolderImportCandidate[];
  /** Present once a person has decided this file; the file cannot be decided twice. */
  readonly decision?: FolderImportActionRecord;
}

/** Every recorded decision, oldest first. Unreadable files are skipped, never rewritten. */
export function folderImportActions(root: string): readonly FolderImportActionRecord[] {
  const dir = join(root, FOLDER_IMPORT_ACTION_DIRECTORY);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .flatMap((file) => {
      try {
        return [JSON.parse(readFileSync(join(dir, file), "utf8")) as FolderImportActionRecord];
      } catch {
        return [];
      }
    });
}

/** The candidates of an ambiguous file (its `pendingId`), or undefined when there is no such file. */
export function folderImportCandidates(
  root: string,
  pendingId: string,
): FolderImportCandidates | undefined {
  const state = loadCatalogState(root).state;
  const pending = state.pending.find((record) => record.id === pendingId);
  if (pending === undefined) return undefined;
  const decision = folderImportActions(root).find((action) => action.pendingId === pendingId);
  const candidates = pending.candidateIds.flatMap((sourceId) => {
    const source = state.sources.find((item) => item.id === sourceId);
    if (source === undefined) return [];
    const versions = state.versions.filter((version) => version.sourceId === sourceId);
    const version = versions.find((item) => item.issued !== undefined) ?? versions[0];
    const authors = state.authorships
      .filter((item) => versions.some((v) => v.id === item.sourceVersionId))
      .sort((a, b) => a.position - b.position)
      .flatMap((item) => {
        const author = state.authors.find((a) => a.id === item.authorId);
        return author === undefined ? [] : [author.displayName];
      });
    const doi = source.externalIds.find((id) => id.scheme === "doi")?.value;
    return [
      {
        sourceId,
        title: source.title,
        ...(doi === undefined ? {} : { doi }),
        ...(version?.issued === undefined ? {} : { year: version.issued }),
        authors,
      },
    ];
  });
  return {
    pendingId,
    importId: pending.importId,
    reason: pending.reason,
    ...(pending.detail === undefined ? {} : { detail: pending.detail }),
    candidates,
    ...(decision === undefined ? {} : { decision }),
  };
}

/** Commit one decision record as its own recoverable transaction. */
async function recordAction(
  root: string,
  draft: Omit<FolderImportActionRecord, "recordVersion" | "id" | "decidedBy">,
): Promise<FolderImportActionOutcome> {
  const counters = new Counters();
  counters.seed("FA", idsOnDisk(root, FOLDER_IMPORT_ACTION_DIRECTORY));
  const id = counters.next("FA");
  const record: FolderImportActionRecord = { recordVersion: 1, id, decidedBy: "person", ...draft };
  const path = `${FOLDER_IMPORT_ACTION_DIRECTORY}/${id}.json`;
  const file = asBytes(record);
  const digest = sha256Hex(canonicalJson(record));
  const transactionId = `tx-${digest.slice(7, 19)}`;
  const eventId = `ev-${digest.slice(19, 31)}`;
  const event = {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: eventId,
    ts: record.ts,
    type: EVENT_TYPE.derivation,
    activity: {
      kind: ACTIVITY_KIND.extraction,
      instrument: "library.folder-import-action.v1",
      capabilityVersion: "library.m7.1",
    },
    used: [],
    generated:
      record.sourceId === undefined ? [] : [{ kind: "source" as const, id: record.sourceId }],
    agent: { id: record.actor.id },
    outcome: "success",
    note: `folder import ${record.kind} on ${record.path} (${id})`,
  };
  const transaction: TransactionRecord = {
    schemaVersion: 1,
    transactionId,
    phase: TRANSACTION_PHASE.commit,
    ts: record.ts,
    author: {
      id: record.actor.id,
      ...(record.actor.session ? { session: record.actor.session } : {}),
    },
    baseRevisions: [],
    changes: [
      {
        path,
        operation: "create" as const,
        newByteHash: sha256Hex(file.bytes),
        newCanonicalHash: file.canonicalHash,
      },
    ],
    canonicalization: CANONICALIZATION_VERSION,
    eventId,
    note: event.note,
  };
  const admission = await new FileLedger(root).commitTransaction({
    transaction,
    event,
    contents: { [path]: file.bytes },
  });
  return admission.accepted
    ? {
        accepted: true,
        actionId: id,
        ...(record.sourceId ? { sourceId: record.sourceId } : {}),
        problems: [],
      }
    : { accepted: false, problems: [...admission.problems] };
}

const refusal = (...problems: string[]): FolderImportActionOutcome => ({
  accepted: false,
  problems,
});

interface AmbiguousRequest {
  readonly root: string;
  readonly folder: string;
  readonly path: string;
  readonly pendingId: string;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
  readonly readFile: FolderImportDeps["readFile"];
}

/** The note an imported file's record carries; the one place its two forms are written. */
function fileNote(unidentified: boolean, path: string): string {
  return unidentified ? `unidentified PDF: ${path}` : `PDF imported from ${path}`;
}

/** Whether a record's raw text carries the note of `path`; the one place that reads the notes back. */
function isNoteOfFile(rawText: string, path: string, unidentifiedOnly = false): boolean {
  return (
    rawText.includes(`"${fileNote(true, path)}"`) ||
    (!unidentifiedOnly && rawText.includes(`"${fileNote(false, path)}"`))
  );
}

/** Checks shared by both decisions about an ambiguous file; returns the bytes when all hold. */
async function ambiguousFile(request: AmbiguousRequest) {
  if (typeof request.actor?.id !== "string" || request.actor.id === "")
    return { problems: ["a decision needs the person who took it"] };
  const view = folderImportCandidates(request.root, request.pendingId);
  if (view === undefined) return { problems: [`no ambiguous file ${request.pendingId}`] };
  if (view.decision !== undefined)
    return {
      problems: [`file already decided by ${view.decision.actor.id} (${view.decision.id})`],
    };
  const pending = loadCatalogState(request.root).state.pending.find(
    (record) => record.id === request.pendingId,
  );
  if (!pending?.rawText || !isNoteOfFile(pending.rawText, request.path))
    return { problems: [`${request.pendingId} does not belong to ${request.path}`] };
  let bytes: Uint8Array;
  try {
    bytes = await request.readFile(join(request.folder, request.path));
  } catch (error) {
    return { problems: [`cannot read ${request.path}: ${(error as Error).message}`] };
  }
  if (bytes.byteLength > MAX_ASSET_BYTES) return { problems: ["PDF exceeds asset byte limit"] };
  if (Buffer.from(bytes).subarray(0, 5).toString() !== "%PDF-") return { problems: ["not a PDF"] };
  const hash = sha256Bytes(bytes);
  if (loadCatalogState(request.root).state.assets.some((asset) => asset.byteHash === hash))
    return { problems: ["this PDF is already in the library"] };
  return { view, pending, bytes };
}

async function attachPdf(
  request: AmbiguousRequest,
  sourceId: string,
  bytes: Uint8Array,
): Promise<string | undefined> {
  const stored = storeAsset(request.root, bytes);
  const attached = await attachFullText({
    root: request.root,
    sourceId,
    versionKind: "other",
    acquired: {
      byteHash: stored.byteHash,
      bytes: stored.bytes,
      mediaType: "application/pdf",
      retrievedFrom: request.path,
      retrievedAt: request.ts,
    },
    actor: request.actor,
    ts: request.ts,
  });
  return attached.accepted ? undefined : attached.problems.join("; ");
}

/** A person picks one candidate: the file's PDF is attached to that source, as a recorded decision. */
export async function pickFolderImportCandidate(
  request: AmbiguousRequest & { readonly sourceId: string },
): Promise<FolderImportActionOutcome> {
  const checked = await ambiguousFile(request);
  if (checked.view === undefined || checked.bytes === undefined)
    return refusal(...(checked.problems ?? []));
  if (!checked.view.candidates.some((candidate) => candidate.sourceId === request.sourceId))
    return refusal(`${request.sourceId} is not a candidate of ${request.pendingId}`);
  const problem = await attachPdf(request, request.sourceId, checked.bytes);
  if (problem !== undefined) return refusal(problem);
  return recordAction(request.root, {
    kind: "pick-candidate",
    path: request.path,
    actor: request.actor,
    ts: request.ts,
    pendingId: request.pendingId,
    importId: checked.view.importId,
    sourceId: request.sourceId,
  });
}

/** A person keeps the file as a new source, whatever the candidates. The file alone is admitted. */
export async function keepFolderImportFileAsNew(
  request: AmbiguousRequest,
): Promise<FolderImportActionOutcome> {
  const checked = await ambiguousFile(request);
  if (checked.pending?.rawText === undefined || checked.bytes === undefined || !checked.view)
    return refusal(...(checked.problems ?? []));
  const ingested = ingestCslJson(`[${checked.pending.rawText}]`, { inputName: request.path });
  const counters = new Counters();
  counters.seed("I", idsOnDisk(request.root, IMPORT_DIRECTORY));
  const admitted = await admitImport({
    root: request.root,
    importId: counters.next("I"),
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    inputName: request.path,
    entries: ingested.entries,
    // No existing sources and no pending: the file is judged alone, so it becomes its own source.
    state: { sources: [], pending: [] },
    policy: { admitWithoutIdentifier: true },
    actor: request.actor,
    ts: request.ts,
  });
  const entry = admitted.entries[0];
  if (!admitted.accepted || entry?.action !== "admitted-new" || entry.sourceId === undefined)
    return refusal(
      ...(admitted.problems.length > 0 ? admitted.problems : ["admission did not create a source"]),
    );
  const problem = await attachPdf(request, entry.sourceId, checked.bytes);
  if (problem !== undefined) return refusal(problem);
  return recordAction(request.root, {
    kind: "keep-as-new",
    path: request.path,
    actor: request.actor,
    ts: request.ts,
    pendingId: request.pendingId,
    importId: checked.view.importId,
    sourceId: entry.sourceId,
  });
}

/**
 * A person types a DOI and/or a title for an unidentified file (its `sourceId`). The typed values
 * are stored unresolved and offline, marked as typed by a person; a malformed DOI is refused.
 */
export async function identifyFolderImportFile(request: {
  readonly root: string;
  readonly path: string;
  readonly sourceId: string;
  readonly doi?: string;
  readonly title?: string;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
}): Promise<FolderImportActionOutcome> {
  if (typeof request.actor?.id !== "string" || request.actor.id === "")
    return refusal("a typed identification needs the person who typed it");
  const typedDoi = request.doi?.trim();
  const title = request.title?.trim();
  if (!typedDoi && !title) return refusal("type a DOI or a title");
  let doi: string | undefined;
  if (typedDoi) {
    doi = normalizeIdentifier("doi", typedDoi)?.value;
    if (doi === undefined)
      return refusal(`"${typedDoi}" is not a valid DOI; a DOI looks like 10.1234/abcd`);
  }
  const state = loadCatalogState(request.root).state;
  const source = state.sources.find((item) => item.id === request.sourceId);
  if (source === undefined) return refusal(`source ${request.sourceId} does not exist`);
  const record = state.imports.find((item) => item.id === source.provenance.importId);
  if (!record?.entryRecords?.some((entry) => isNoteOfFile(entry.rawText, request.path, true)))
    return refusal(`${request.path} was not kept as an unidentified file`);
  const earlier = folderImportTypedIdentifications(request.root).get(request.sourceId);
  if (earlier !== undefined)
    return refusal(
      `already decided: ${earlier.actor.id} typed this on ${earlier.ts}. It cannot be typed again.`,
    );
  return recordAction(request.root, {
    kind: "typed-identification",
    path: request.path,
    actor: request.actor,
    ts: request.ts,
    sourceId: request.sourceId,
    ...(doi === undefined || !typedDoi ? {} : { doi, typedDoi }),
    ...(title ? { title } : {}),
    resolved: false,
  });
}

/** The typed identification in force per source: the latest one, with who typed it and when. */
export function folderImportTypedIdentifications(
  root: string,
): ReadonlyMap<string, FolderImportActionRecord> {
  const latest = new Map<string, FolderImportActionRecord>();
  for (const action of folderImportActions(root))
    if (action.kind === "typed-identification" && action.sourceId !== undefined)
      latest.set(action.sourceId, action);
  return latest;
}

/** Marks a value a person typed over a source's imported metadata. Resolving it is M10's job. */
export interface TypedByPerson {
  readonly by: "person";
  readonly actor: string;
  readonly ts: string;
  readonly actionId: string;
  /** Which of the source's fields now show the typed value. */
  readonly fields: readonly (SourceEditField | "keywords")[];
  readonly resolved: false;
}

/**
 * The one read view of typed identifications: returns each item with the typed title and/or DOI
 * laid over its imported ones, plus `typed` saying so. Items nobody typed for come back as they
 * are. Source records are never touched; this only shapes what is shown. `root` is the library
 * the items belong to, so call it once per library. Works for one item (detail) or many (list).
 */
export function overlayTypedIdentifications<
  T extends { readonly sourceId: string; readonly title: string; readonly doi?: string },
>(root: string, items: readonly T[]): (T & { readonly typed?: TypedByPerson })[] {
  const typed = folderImportTypedIdentifications(root);
  return items.map((item) => {
    const action = typed.get(item.sourceId);
    if (action === undefined) return item;
    const fields: ("title" | "doi")[] = [
      ...(action.title ? (["title"] as const) : []),
      ...(action.doi ? (["doi"] as const) : []),
    ];
    return {
      ...item,
      ...(action.title ? { title: action.title } : {}),
      ...(action.doi ? { doi: action.doi } : {}),
      typed: {
        by: "person",
        actor: action.actor.id,
        ts: action.ts,
        actionId: action.id,
        fields,
        resolved: false,
      },
    };
  });
}
