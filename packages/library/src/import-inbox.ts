/**
 * The documents to review (S14). A bibliography file or a PDF lands here, one document per entry or
 * file, with the metadata that could be read. Nothing enters a library by itself: a person promotes
 * each document, and the promotion goes through the library's ordinary admission.
 *
 * WHERE IT LIVES: `<project>/<imports folder of the layout>/documents.jsonl`, the project's derived-data area,
 * beside the discover runs and the selection. It is plain append-only JSON Lines, one event per line,
 * and the current documents are the fold of those lines. It is never part of a library, so a document
 * that is only waiting writes nothing to any library. A PDF's bytes, when a PDF lands here, go under the
 * same content-addressed layout a library uses (`library/blobs/`), rooted in this folder, through the
 * library's own `storeAsset`, so a promoted document attaches the very file it came from.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import { readAsset, removeAsset, sha256Bytes, storeAsset } from "./assets.js";
import type { IngestedEntry, IngestedFields } from "./ingest.js";
import { ASSET_MEDIA_TYPE, type AssetMediaType } from "./records.js";

export const INBOX_DIRECTORY = layoutRelative("imports");
const INBOX_FILE = "documents.jsonl";

export const INBOX_FORMATS = ["bibtex", "ris", "csl-json", "pdf"] as const;
export type InboxFormat = (typeof INBOX_FORMATS)[number];

/** `identified`: a title and an identifier were read. `from_header` / `from_bib`: a title or a DOI was read. `nothing`: neither. */
export const INBOX_OUTCOMES = ["identified", "from_header", "from_bib", "nothing"] as const;
export type InboxOutcome = (typeof INBOX_OUTCOMES)[number];

/** The metadata a person may edit, under the library's own field names. */
export const INBOX_FIELDS = [
  "title",
  "authors",
  "year",
  "container",
  "doi",
  "isbn",
  "issn",
  "url",
  "abstract",
  "keywords",
  "volume",
  "pages",
  "publisher",
  "entryType",
] as const;
export type InboxField = (typeof INBOX_FIELDS)[number];

export interface InboxPromotion {
  readonly libraryId: string;
  readonly sourceId: string;
  readonly importId: string;
  /** Who promoted it: the actor the ledger records for the admission. */
  readonly by: string;
  readonly ts: string;
}

/** Where an excluded document came from (ADR-0058): the library source a person took out of the reading view. */
export interface InboxExclusion {
  readonly libraryId: string;
  readonly sourceId: string;
  /** The library's `EX-nnnn` record of the act. */
  readonly exclusionId: string;
  readonly by: string;
  readonly ts: string;
  readonly reason?: string;
}

/** One document as it was read. Never rewritten; a person's edit is a later event. */
export interface InboxDocument {
  readonly id: string;
  /** Idempotency: the same entry of the same file, imported for the same library, is one document. */
  readonly key: string;
  readonly format: InboxFormat;
  /** The project file the document came from. */
  readonly source: string;
  /** The library the import was made for. The person still chooses where it goes. */
  readonly libraryId: string;
  readonly position: number;
  readonly entryKey?: string;
  /** The adapter and payload the entry was read from, so promotion admits exactly what was read. */
  readonly adapterVersion: string;
  readonly payloadHash: string;
  readonly raw: string;
  readonly rawHash: string;
  readonly read: IngestedFields;
  readonly problems: readonly string[];
  readonly outcome: InboxOutcome;
  readonly identifiedBy?: { readonly scheme: string; readonly value: string };
  readonly importedAt: string;
  readonly importedBy: string;
  /** Set when the document is a library source a person excluded; promoting it into that library restores the source. */
  readonly excludedFrom?: InboxExclusion;
  /** A PDF's bytes, held in this folder's blob store (`storeAsset`). Absent for a bibliography entry. */
  readonly asset?: InboxAsset;
}
export interface InboxAsset {
  readonly byteHash: string;
  readonly bytes: number;
  readonly mediaType: AssetMediaType;
}

/** What a document has in common with a reference it was held back for (ADR-0005). */
export const INBOX_LIKENESS = ["doi", "isbn", "title", "authors"] as const;
export type InboxLikeness = (typeof INBOX_LIKENESS)[number];

/** A library held the document back: it may be the work this reference is. */
export interface InboxQuestion {
  /** `<library>:<source>`. */
  readonly qualifiedRef: string;
  readonly likeness: InboxLikeness;
}

/** A work found by the document's title, as the database holds it. It is only a question until a person answers. */
export type InboxCandidate = IngestedFields & { readonly title: string; readonly doi: string };

/** A person's answer: one of the works found, none of them, or none because it is a work of its own. */
export interface InboxSettlement {
  readonly answer: "work" | "none" | "new";
  /** The work chosen. Its fields are what the document says, under what the person types. */
  readonly work?: InboxCandidate;
  readonly by: string;
  readonly ts: string;
}

export interface InboxRecord {
  readonly document: InboxDocument;
  /** The works found by its title, while nobody has said which one it is. */
  readonly candidates: readonly InboxCandidate[];
  readonly settled?: InboxSettlement;
  /** The references a library held this document back for; a person answers each one. */
  readonly questions: readonly InboxQuestion[];
  /** The references a person said are other works, `<library>:<source>`. */
  readonly apart: readonly string[];
  /** The values a person set, by field. `null` cleared the field. */
  readonly edits: Readonly<Record<string, unknown>>;
  readonly promotion?: InboxPromotion;
}

/** What an import hands over before an id is given. */
export interface InboxDraft {
  readonly format: InboxFormat;
  readonly source: string;
  readonly libraryId: string;
  readonly adapterVersion: string;
  readonly payloadHash: string;
  readonly entry: IngestedEntry;
  /** A PDF whose identity an online lookup confirmed. Offline, a PDF is never `identified`. */
  readonly resolved?: boolean;
  /** A PDF's exact bytes. The same bytes for the same library are the same document. */
  readonly bytes?: Uint8Array;
}

type InboxEvent =
  | { readonly op: "import"; readonly document: InboxDocument }
  | {
      readonly op: "edit";
      readonly id: string;
      readonly edits: Readonly<Record<string, unknown>>;
      readonly by: string;
      readonly ts: string;
    }
  | { readonly op: "promote"; readonly id: string; readonly promotion: InboxPromotion }
  | {
      readonly op: "question";
      readonly id: string;
      readonly questions: readonly InboxQuestion[];
      readonly by: string;
      readonly ts: string;
    }
  /** A person said that the document and a reference are two works. */
  | {
      readonly op: "apart";
      readonly id: string;
      readonly qualifiedRef: string;
      readonly by: string;
      readonly ts: string;
    }
  /** Works found by the title of the document. */
  | {
      readonly op: "candidates";
      readonly id: string;
      readonly works: readonly InboxCandidate[];
      readonly by: string;
      readonly ts: string;
    }
  /** The PDF of a document that was read without it. */
  | { readonly op: "asset"; readonly id: string; readonly asset: InboxAsset }
  | { readonly op: "settle"; readonly id: string; readonly settled: InboxSettlement }
  /** A waiting document removed for good. The line stays: the log keeps the fact. */
  | { readonly op: "discard"; readonly id: string; readonly by: string; readonly ts: string };

const inboxRoot = (workspace: string): string => join(workspace, INBOX_DIRECTORY);
const filePath = (workspace: string): string => join(inboxRoot(workspace), INBOX_FILE);

/** The bytes of a waiting PDF, checked against their hash; undefined when the document holds no PDF. */
export function inboxAssetBytes(workspace: string, document: InboxDocument): Buffer | undefined {
  return document.asset === undefined
    ? undefined
    : readAsset(inboxRoot(workspace), document.asset.byteHash);
}

function readEvents(workspace: string): InboxEvent[] {
  const path = filePath(workspace);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as InboxEvent); // Corrupt storage must never read as empty.
}

function foldEvents(workspace: string): { records: InboxRecord[]; allIds: string[] } {
  const records = new Map<
    string,
    {
      document: InboxDocument;
      edits: Record<string, unknown>;
      questions: readonly InboxQuestion[];
      candidates: readonly InboxCandidate[];
      settled?: InboxSettlement;
      apart: string[];
      promotion?: InboxPromotion;
    }
  >();
  const allIds: string[] = [];
  for (const event of readEvents(workspace)) {
    if (event.op === "import") {
      records.set(event.document.id, {
        document: event.document,
        edits: {},
        questions: [],
        candidates: [],
        apart: [],
      });
      allIds.push(event.document.id);
      continue;
    }
    if (event.op === "discard") {
      records.delete(event.id);
      continue;
    }
    const record = records.get(event.id);
    if (record === undefined) continue;
    if (event.op === "edit") {
      Object.assign(record.edits, event.edits);
      // What was asked was asked of the values it had: the library is asked again with the new ones.
      record.questions = [];
      // A person who types what it is has answered.
      record.candidates = [];
    } else if (event.op === "candidates") record.candidates = event.works;
    else if (event.op === "settle") {
      record.settled = event.settled;
      record.candidates = [];
      record.questions = [];
    } else if (event.op === "question") record.questions = event.questions;
    else if (event.op === "apart") record.apart.push(event.qualifiedRef);
    else if (event.op === "asset") record.document = { ...record.document, asset: event.asset };
    else record.promotion = event.promotion;
  }
  return { records: [...records.values()], allIds };
}

/** The documents to review, oldest first. A discarded document is no longer listed. */
export function inboxRecords(workspace: string): InboxRecord[] {
  return foldEvents(workspace).records;
}

export function inboxRecord(workspace: string, id: string): InboxRecord | undefined {
  return inboxRecords(workspace).find((record) => record.document.id === id);
}

/** What is known of the document before anybody types: what was read, or the work a person said it is. */
const knownFields = ({ document, settled }: InboxRecord): Record<string, unknown> => ({
  ...document.read,
  ...settled?.work,
});

/** What the document says now: what is known, with each person's edit on top. */
export function inboxEffectiveFields(record: InboxRecord): IngestedFields {
  const fields = knownFields(record);
  for (const [name, value] of Object.entries(record.edits)) {
    if (value === null) delete fields[name];
    else fields[name] = value;
  }
  return fields as IngestedFields;
}

/** The fields whose value a person changed from what was read. An edit back to the read value is not typed. */
export function inboxTypedFields(record: InboxRecord): string[] {
  const read = knownFields(record);
  const now = inboxEffectiveFields(record) as Record<string, unknown>;
  return Object.keys(record.edits)
    .filter((name) => JSON.stringify(read[name] ?? null) !== JSON.stringify(now[name] ?? null))
    .sort();
}

const hasText = (value: unknown): boolean =>
  (typeof value === "string" && value.trim() !== "") ||
  (Array.isArray(value) && value.some((item) => typeof item === "string" && item.trim() !== ""));

const IDENTIFIERS = [
  ["doi", "doi"],
  ["isbn", "isbn"],
  ["issn", "issn"],
  ["url", "url"],
] as const;

/** What the read fields support, and the outcome that follows from it. Pure. */
export function inboxOutcome(
  format: InboxFormat,
  fields: IngestedFields,
  resolved = false,
): { outcome: InboxOutcome; identifiedBy?: { scheme: string; value: string } } {
  const identifier = IDENTIFIERS.find(([, key]) => hasText(fields[key]));
  const identifiedBy =
    identifier === undefined
      ? undefined
      : { scheme: identifier[0], value: String(fields[identifier[1]]).trim() };
  if (resolved)
    return identifiedBy === undefined
      ? { outcome: "identified" }
      : { outcome: "identified", identifiedBy };
  if (hasText(fields.title) && identifiedBy !== undefined)
    return { outcome: "identified", identifiedBy };
  if (hasText(fields.title) || identifiedBy !== undefined)
    return {
      outcome: format === "pdf" ? "from_header" : "from_bib",
      ...(identifiedBy ? { identifiedBy } : {}),
    };
  return { outcome: "nothing" };
}

function keyOf(draft: InboxDraft): string {
  // A PDF is its bytes. The file that comes with an entry is not: two chapters can share one.
  const identity =
    draft.format === "pdf" && draft.bytes !== undefined
      ? sha256Bytes(draft.bytes)
      : draft.payloadHash;
  return createHash("sha256")
    .update([draft.libraryId, identity, String(draft.entry.position)].join("\u0000"))
    .digest("hex");
}

/**
 * Keep every draft as a document. A draft already held (same key) is not written again: its id is
 * returned as it was. Nothing here touches a library.
 */
export function recordInboxDocuments(
  workspace: string,
  drafts: readonly InboxDraft[],
  by: string,
  ts: string,
): {
  documentIds: string[];
  documents: InboxDocument[];
  created: number;
  existing: number;
  /** How many of them have now a PDF that was not held before. */
  pdfs: number;
  /** Those that are in a library already and came without a PDF, by the place of their draft: it is for the library. */
  promoted: { draft: number; promotion: InboxPromotion }[];
} {
  const promotions = new Map<string, InboxPromotion>();
  const held = new Map<string, InboxDocument>(
    inboxRecords(workspace).map((record) => {
      if (record.promotion !== undefined) promotions.set(record.document.key, record.promotion);
      return [record.document.key, record.document];
    }),
  );
  const assetOf = (bytes: Uint8Array): InboxAsset => {
    const stored = storeAsset(inboxRoot(workspace), bytes);
    return { byteHash: stored.byteHash, bytes: stored.bytes, mediaType: ASSET_MEDIA_TYPE.pdf };
  };
  // A discarded document's id is never given again: the log keeps naming it.
  let highest = foldEvents(workspace).allIds.reduce((max, id) => {
    const match = /^D-(\d+)$/.exec(id);
    return match?.[1] === undefined ? max : Math.max(max, Number(match[1]));
  }, 0);
  const lines: string[] = [];
  const documentIds: string[] = [];
  const documents: InboxDocument[] = [];
  let created = 0;
  let existing = 0;
  let pdfs = 0;
  const promoted: { draft: number; promotion: InboxPromotion }[] = [];
  for (const [at, draft] of drafts.entries()) {
    const key = keyOf(draft);
    const previous = held.get(key);
    if (previous !== undefined) {
      let now = previous;
      if (draft.bytes !== undefined && previous.asset === undefined) {
        const promotion = promotions.get(key);
        if (promotion !== undefined) promoted.push({ draft: at, promotion });
        else {
          const asset = assetOf(draft.bytes);
          lines.push(JSON.stringify({ op: "asset", id: previous.id, asset } satisfies InboxEvent));
          now = { ...previous, asset };
          held.set(key, now);
          pdfs++;
        }
      }
      documentIds.push(now.id);
      documents.push(now);
      existing++;
      continue;
    }
    highest++;
    const id = `D-${String(highest).padStart(4, "0")}`;
    // The bytes are stored before the event that names them, so an event never points at nothing.
    const asset = draft.bytes === undefined ? undefined : assetOf(draft.bytes);
    if (asset !== undefined) pdfs++;
    const { outcome, identifiedBy } = inboxOutcome(
      draft.format,
      draft.entry.fields,
      draft.resolved,
    );
    const document: InboxDocument = {
      id,
      key,
      format: draft.format,
      source: draft.source,
      libraryId: draft.libraryId,
      position: draft.entry.position,
      ...(draft.entry.key === undefined ? {} : { entryKey: draft.entry.key }),
      adapterVersion: draft.adapterVersion,
      payloadHash: draft.payloadHash,
      raw: draft.entry.raw,
      rawHash: draft.entry.rawHash,
      read: draft.entry.fields,
      problems: [...draft.entry.problems],
      outcome,
      ...(identifiedBy === undefined ? {} : { identifiedBy }),
      importedAt: ts,
      importedBy: by,
      ...(asset === undefined ? {} : { asset }),
    };
    held.set(key, document);
    documentIds.push(id);
    documents.push(document);
    lines.push(JSON.stringify({ op: "import", document } satisfies InboxEvent));
    created++;
  }
  if (lines.length > 0) append(workspace, lines);
  return { documentIds, documents, created, existing, pdfs, promoted };
}

/** A person's edit of a waiting document. The caller has validated the values. */
export function recordInboxEdit(
  workspace: string,
  id: string,
  edits: Readonly<Record<string, unknown>>,
  by: string,
  ts: string,
): void {
  append(workspace, [JSON.stringify({ op: "edit", id, edits, by, ts } satisfies InboxEvent)]);
}

/** A library held the document back for these references. The person decides; nothing was written to the library. */
export function recordInboxQuestions(
  workspace: string,
  id: string,
  questions: readonly InboxQuestion[],
  by: string,
  ts: string,
): void {
  append(workspace, [
    JSON.stringify({ op: "question", id, questions, by, ts } satisfies InboxEvent),
  ]);
}

/** A person's answer: this document is another work than that reference. */
export function recordInboxApart(
  workspace: string,
  id: string,
  qualifiedRef: string,
  by: string,
  ts: string,
): void {
  append(workspace, [
    JSON.stringify({ op: "apart", id, qualifiedRef, by, ts } satisfies InboxEvent),
  ]);
}

/** Works found by the document's title. A document somebody answered for is not asked about again. */
export function recordInboxCandidates(
  workspace: string,
  id: string,
  works: readonly InboxCandidate[],
  by: string,
  ts: string,
): void {
  append(workspace, [JSON.stringify({ op: "candidates", id, works, by, ts } satisfies InboxEvent)]);
}

/** A person's answer about the works found by the title. */
export function recordInboxSettlement(
  workspace: string,
  id: string,
  settled: InboxSettlement,
): void {
  append(workspace, [JSON.stringify({ op: "settle", id, settled } satisfies InboxEvent)]);
}

/** The document moved into a library. From here it is no longer waiting. */
export function recordInboxPromotion(
  workspace: string,
  id: string,
  promotion: InboxPromotion,
): void {
  append(workspace, [JSON.stringify({ op: "promote", id, promotion } satisfies InboxEvent)]);
}

/**
 * A library source a person excluded becomes a document to review (ADR-0058). It holds what the source
 * says now (the person's edits included) and, when the source has a PDF, those exact bytes in this
 * folder's blob store. The library keeps its own records: nothing there is copied back on promotion.
 */
export function recordExcludedDocument(
  workspace: string,
  input: {
    readonly format: InboxFormat;
    /** What the document names as its file: the library reference it came from. */
    readonly source: string;
    readonly libraryId: string;
    readonly fields: IngestedFields;
    readonly excludedFrom: InboxExclusion;
    readonly bytes?: Uint8Array;
  },
): InboxDocument {
  const { allIds } = foldEvents(workspace);
  const highest = allIds.reduce((max, id) => {
    const match = /^D-(\d+)$/.exec(id);
    return match?.[1] === undefined ? max : Math.max(max, Number(match[1]));
  }, 0);
  const id = `D-${String(highest + 1).padStart(4, "0")}`;
  const stored =
    input.bytes === undefined ? undefined : storeAsset(inboxRoot(workspace), input.bytes);
  const raw = JSON.stringify(input.fields);
  const rawHash = sha256Bytes(Buffer.from(raw, "utf8"));
  const { outcome, identifiedBy } = inboxOutcome(input.format, input.fields, true);
  const document: InboxDocument = {
    id,
    key: createHash("sha256")
      .update(["excluded", input.libraryId, input.excludedFrom.exclusionId].join("\u0000"))
      .digest("hex"),
    format: input.format,
    source: input.source,
    libraryId: input.libraryId,
    position: 0,
    adapterVersion: "library-exclusion@1",
    payloadHash: rawHash,
    raw,
    rawHash,
    read: input.fields,
    problems: [],
    outcome,
    ...(identifiedBy === undefined ? {} : { identifiedBy }),
    importedAt: input.excludedFrom.ts,
    importedBy: input.excludedFrom.by,
    excludedFrom: input.excludedFrom,
    ...(stored === undefined
      ? {}
      : {
          asset: {
            byteHash: stored.byteHash,
            bytes: stored.bytes,
            mediaType: ASSET_MEDIA_TYPE.pdf,
          },
        }),
  };
  append(workspace, [JSON.stringify({ op: "import", document } satisfies InboxEvent)]);
  return document;
}

/**
 * Remove a waiting document for good: the line that says so is appended (the log keeps the fact), the
 * document stops being listed, and its PDF copy is deleted from disk unless another live document still
 * names the same bytes. Returns whether the bytes were deleted. The caller has checked the document is waiting.
 */
export function discardInboxDocument(
  workspace: string,
  id: string,
  by: string,
  ts: string,
): { removed: boolean; bytesDeleted: boolean } {
  const record = inboxRecord(workspace, id);
  if (record === undefined) return { removed: false, bytesDeleted: false };
  append(workspace, [JSON.stringify({ op: "discard", id, by, ts } satisfies InboxEvent)]);
  const hash = record.document.asset?.byteHash;
  if (hash === undefined) return { removed: true, bytesDeleted: false };
  const shared = inboxRecords(workspace).some((other) => other.document.asset?.byteHash === hash);
  if (shared) return { removed: true, bytesDeleted: false };
  return { removed: true, bytesDeleted: removeAsset(inboxRoot(workspace), hash) };
}

function append(workspace: string, lines: readonly string[]): void {
  const path = filePath(workspace);
  mkdirSync(join(path, ".."), { recursive: true });
  appendFileSync(path, `${lines.join("\n")}\n`, { mode: 0o600 });
}
