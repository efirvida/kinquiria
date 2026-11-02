/**
 * The documents to review (S14). A bibliography file or a PDF lands here, one document per entry or
 * file, with the metadata that could be read. Nothing enters a library by itself: a person promotes
 * each document, and the promotion goes through the library's ordinary admission.
 *
 * WHERE IT LIVES: `<project>/.workbench/imports/documents.jsonl`, the project's derived-data area,
 * beside the discover runs and the selection. It is plain append-only JSON Lines, one event per line,
 * and the current documents are the fold of those lines. It is never part of a library, so a document
 * that is only waiting writes nothing to any library. A PDF's bytes, when a PDF lands here, go under the
 * same content-addressed layout a library uses (`library/blobs/`), rooted in this folder, through the
 * library's own `storeAsset`, so a promoted document attaches the very file it came from.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readAsset, sha256Bytes, storeAsset } from "./assets.js";
import type { IngestedEntry, IngestedFields } from "./ingest.js";
import { ASSET_MEDIA_TYPE, type AssetMediaType } from "./records.js";

export const INBOX_DIRECTORY = ".workbench/imports";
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
  /** A PDF's bytes, held in this folder's blob store (`storeAsset`). Absent for a bibliography entry. */
  readonly asset?: {
    readonly byteHash: string;
    readonly bytes: number;
    readonly mediaType: AssetMediaType;
  };
}

export interface InboxRecord {
  readonly document: InboxDocument;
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
  | { readonly op: "promote"; readonly id: string; readonly promotion: InboxPromotion };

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

/** The documents to review, oldest first. */
export function inboxRecords(workspace: string): InboxRecord[] {
  const records = new Map<
    string,
    { document: InboxDocument; edits: Record<string, unknown>; promotion?: InboxPromotion }
  >();
  for (const event of readEvents(workspace)) {
    if (event.op === "import") {
      records.set(event.document.id, { document: event.document, edits: {} });
      continue;
    }
    const record = records.get(event.id);
    if (record === undefined) continue;
    if (event.op === "edit") Object.assign(record.edits, event.edits);
    else record.promotion = event.promotion;
  }
  return [...records.values()];
}

export function inboxRecord(workspace: string, id: string): InboxRecord | undefined {
  return inboxRecords(workspace).find((record) => record.document.id === id);
}

/** What the document says now: what was read, with each person's edit on top. */
export function inboxEffectiveFields(record: InboxRecord): IngestedFields {
  const fields: Record<string, unknown> = { ...record.document.read };
  for (const [name, value] of Object.entries(record.edits)) {
    if (value === null) delete fields[name];
    else fields[name] = value;
  }
  return fields as IngestedFields;
}

/** The fields whose value a person changed from what was read. An edit back to the read value is not typed. */
export function inboxTypedFields(record: InboxRecord): string[] {
  const read = record.document.read as Record<string, unknown>;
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
  const identity = draft.bytes === undefined ? draft.payloadHash : sha256Bytes(draft.bytes);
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
): { documentIds: string[]; documents: InboxDocument[]; created: number; existing: number } {
  const held = new Map<string, InboxDocument>(
    inboxRecords(workspace).map((record) => [record.document.key, record.document]),
  );
  let highest = [...held.values()].reduce((max, document) => {
    const match = /^D-(\d+)$/.exec(document.id);
    return match?.[1] === undefined ? max : Math.max(max, Number(match[1]));
  }, 0);
  const lines: string[] = [];
  const documentIds: string[] = [];
  const documents: InboxDocument[] = [];
  let created = 0;
  let existing = 0;
  for (const draft of drafts) {
    const key = keyOf(draft);
    const previous = held.get(key);
    if (previous !== undefined) {
      documentIds.push(previous.id);
      documents.push(previous);
      existing++;
      continue;
    }
    highest++;
    const id = `D-${String(highest).padStart(4, "0")}`;
    // The bytes are stored before the event that names them, so an event never points at nothing.
    const stored =
      draft.bytes === undefined ? undefined : storeAsset(inboxRoot(workspace), draft.bytes);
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
    held.set(key, document);
    documentIds.push(id);
    documents.push(document);
    lines.push(JSON.stringify({ op: "import", document } satisfies InboxEvent));
    created++;
  }
  if (lines.length > 0) append(workspace, lines);
  return { documentIds, documents, created, existing };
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

/** The document moved into a library. From here it is no longer waiting. */
export function recordInboxPromotion(
  workspace: string,
  id: string,
  promotion: InboxPromotion,
): void {
  append(workspace, [JSON.stringify({ op: "promote", id, promotion } satisfies InboxEvent)]);
}

function append(workspace: string, lines: readonly string[]): void {
  const path = filePath(workspace);
  mkdirSync(join(path, ".."), { recursive: true });
  appendFileSync(path, `${lines.join("\n")}\n`, { mode: 0o600 });
}
