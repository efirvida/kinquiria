/**
 * A person's edit of a reference already in a library (ADR-0057).
 *
 * WHERE IT LIVES: `library/source-edits/SE-nnnn.json`, one append-only record per edit, committed
 * through the ledger like a folder-import decision. The records a provider or a file produced
 * (sources, versions, authorships) are never touched. The edit is a NEW assertion with provenance
 * `person`, the actor and a timestamp, and it records what each field said just before (`from`), so
 * the original stays readable for ever.
 *
 * HOW IT IS READ: `foldSourceEdits` lays the edits in force over the loaded records, the way
 * `effectiveConcepts` lays decisions over concepts. Every reader of the catalogue (table, detail,
 * retrieval, bibliometrics, keyword index, admission) then sees the edited value without knowing
 * about edits. A field cleared by a person is absent for readers; the history says who cleared it.
 *
 * KEYWORDS are not here: they are declared labels and never rewritten (ADR-0011); a keyword a person
 * adds goes to the library's `vocabulary/assertions.jsonl` as `manual`.
 */
import { ACTIVITY_KIND, EVENT_SCHEMA_VERSION, EVENT_TYPE } from "@kinquiria/core";
import {
  CANONICALIZATION_VERSION,
  canonicalJson,
  FileLedger,
  sha256Hex,
  TRANSACTION_PHASE,
  type TransactionRecord,
} from "@kinquiria/ledger";
import { asBytes, Counters, idsOnDisk } from "./admission.js";
import type { CatalogState } from "./catalog.js";
import { normalizeIdentifier } from "./normalize.js";
import {
  AUTHOR_ROLE,
  type AuthorRecord,
  type AuthorshipRecord,
  type BibliographicIdScheme,
  type SourceRecord,
  type SourceVersionRecord,
  WORK_KIND,
  type WorkKind,
} from "./records.js";

export const SOURCE_EDIT_DIRECTORY = "library/source-edits";

/** The fields a person may edit on an accepted reference: the inbox editor's fields, keywords apart. */
export const SOURCE_EDIT_FIELDS = [
  "title",
  "authors",
  "year",
  "container",
  "doi",
  "isbn",
  "issn",
  "url",
  "abstract",
  "volume",
  "pages",
  "publisher",
  "entryType",
] as const;
export type SourceEditField = (typeof SOURCE_EDIT_FIELDS)[number];

/** A field's value as the editor holds it: text, or a list of names for the authors. `null`: none. */
export type SourceEditValue = string | readonly string[] | null;

export interface SourceEditChange {
  readonly field: SourceEditField;
  /** What the field said just before this edit (`null`: it said nothing). */
  readonly from: SourceEditValue;
  /** What it says now (`null`: a person cleared it). */
  readonly to: SourceEditValue;
}

/** One edit of one reference. Never rewritten; a later edit is a later record. */
export interface SourceEditRecord {
  readonly recordVersion: 1;
  readonly id: string;
  readonly sourceId: string;
  readonly actor: { readonly id: string };
  readonly ts: string;
  /** The edit is a person's, never a provider's or the importer's. */
  readonly by: "person";
  readonly changes: readonly SourceEditChange[];
}

/** One line of the history of a reference's edits. */
export interface SourceEditHistoryEntry {
  readonly editId: string;
  readonly field: SourceEditField;
  readonly from: SourceEditValue;
  readonly to: SourceEditValue;
  readonly actor: string;
  readonly at: string;
}

const isField = (value: unknown): value is SourceEditField =>
  (SOURCE_EDIT_FIELDS as readonly string[]).includes(value as string);

const isValue = (value: unknown): value is SourceEditValue =>
  value === null ||
  typeof value === "string" ||
  (Array.isArray(value) && value.every((item) => typeof item === "string"));

export function validateSourceEditRecord(
  value: unknown,
): readonly { path: string; message: string }[] {
  const problems: { path: string; message: string }[] = [];
  const record = value as Partial<SourceEditRecord> | null;
  if (typeof record !== "object" || record === null)
    return [{ path: "", message: "must be an object" }];
  if (record.recordVersion !== 1) problems.push({ path: "recordVersion", message: "must be 1" });
  for (const key of ["id", "sourceId", "ts"] as const)
    if (typeof record[key] !== "string" || record[key] === "")
      problems.push({ path: key, message: "must be a non-empty string" });
  if (record.by !== "person") problems.push({ path: "by", message: "must be person" });
  if (typeof record.actor?.id !== "string" || record.actor.id === "")
    problems.push({ path: "actor.id", message: "must be a non-empty string" });
  if (!Array.isArray(record.changes) || record.changes.length === 0)
    problems.push({ path: "changes", message: "must be a non-empty list" });
  else
    record.changes.forEach((change, index) => {
      if (!isField(change?.field))
        problems.push({ path: `changes[${index}].field`, message: "unknown field" });
      if (!isValue(change?.from) || !isValue(change?.to))
        problems.push({
          path: `changes[${index}]`,
          message: "from and to must be text, a list or null",
        });
    });
  return problems;
}

// ------------------------------------------------------------------------------------ the fold

/** Work kind for a declared entry type: BibTeX types and the usual CSL ones. */
export function workKindOfEntryType(entryType: string): WorkKind {
  switch (entryType.toLowerCase()) {
    case "article":
    case "article-journal":
    case "journal-article":
    case "article-magazine":
    case "article-newspaper":
      return WORK_KIND.article;
    case "book":
    case "booklet":
    case "proceedings":
    case "monograph":
      return WORK_KIND.book;
    case "inbook":
    case "incollection":
    case "inproceedings":
    case "conference":
    case "chapter":
    case "paper-conference":
    case "book-chapter":
      return WORK_KIND.chapter;
    case "dataset":
      return WORK_KIND.dataset;
    case "software":
      return WORK_KIND.software;
    case "preprint":
    case "posted-content":
      return WORK_KIND.preprint;
    default:
      return WORK_KIND.other;
  }
}

/** The edits in force per source, per field: the latest change of each field wins. */
export function editsInForce(
  edits: readonly SourceEditRecord[],
): ReadonlyMap<string, ReadonlyMap<SourceEditField, SourceEditValue>> {
  const bySource = new Map<string, Map<SourceEditField, SourceEditValue>>();
  for (const edit of orderedSourceEdits(edits)) {
    const fields = bySource.get(edit.sourceId) ?? new Map<SourceEditField, SourceEditValue>();
    bySource.set(edit.sourceId, fields);
    for (const change of edit.changes) fields.set(change.field, change.to);
  }
  return bySource;
}

export function orderedSourceEdits(edits: readonly SourceEditRecord[]): SourceEditRecord[] {
  const n = (id: string) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);
  return [...edits].sort((a, b) => n(a.id) - n(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const setOrDrop = <K extends string>(
  record: object,
  key: K,
  value: string | null,
): Record<string, unknown> => {
  const next: Record<string, unknown> = { ...record };
  if (value === null) delete next[key];
  else next[key] = value;
  return next;
};

const NORMALIZED_SCHEMES = ["doi", "isbn", "issn"] as const;

/** The record state with the person's edits laid over it. Records without an edit are returned as they are. */
export function foldSourceEdits<
  S extends Pick<CatalogState, "sources" | "versions" | "authors" | "authorships">,
>(state: S, edits: readonly SourceEditRecord[]): S {
  if (edits.length === 0) return state;
  const inForce = editsInForce(edits);
  const lastEdit = new Map<string, string>();
  for (const edit of orderedSourceEdits(edits)) lastEdit.set(edit.sourceId, edit.id);
  const authors = [...state.authors];
  const authorships: AuthorshipRecord[] = [...state.authorships];
  const versions: SourceVersionRecord[] = [...state.versions];

  const sources = state.sources.map((source) => {
    const fields = inForce.get(source.id);
    if (fields === undefined) return source;
    const editId = lastEdit.get(source.id) ?? "SE-0000";
    let next: SourceRecord = source;
    for (const [field, value] of fields) {
      const text = typeof value === "string" ? value : null;
      if (field === "title" && text !== null) next = { ...next, title: text };
      if (field === "doi" || field === "isbn" || field === "issn" || field === "url") {
        const scheme = field as BibliographicIdScheme;
        const kept = next.externalIds.filter((assertion) => assertion.scheme !== scheme);
        const normalized =
          text === null || field === "url"
            ? undefined
            : (NORMALIZED_SCHEMES as readonly string[]).includes(field)
              ? normalizeIdentifier(field as "doi" | "isbn" | "issn", text)
              : undefined;
        next = {
          ...next,
          externalIds:
            text === null
              ? kept
              : [
                  {
                    scheme,
                    value: normalized?.value ?? text,
                    origin: `person:${editId}`,
                    validationStatus: normalized === undefined ? "declared" : "normalized",
                  },
                  ...kept,
                ],
        };
      }
      if (field === "entryType" && text !== null)
        next = { ...next, workKind: workKindOfEntryType(text) };
    }
    const mine = versions
      .map((version, index) => ({ version, index }))
      .filter(({ version }) => version.sourceId === source.id);
    for (const { version, index } of mine) {
      let patched: object = version;
      for (const [field, value] of fields) {
        const text = typeof value === "string" ? value : null;
        if (field === "year") patched = setOrDrop(patched, "issued", text);
        else if (
          field === "container" ||
          field === "abstract" ||
          field === "volume" ||
          field === "pages" ||
          field === "publisher" ||
          field === "entryType"
        )
          patched = setOrDrop(patched, field, text);
      }
      if (patched !== version) versions[index] = patched as SourceVersionRecord;
    }
    const names = fields.get("authors");
    if (Array.isArray(names) || (fields.has("authors") && names === null)) {
      const myVersionIds = new Set(mine.map(({ version }) => version.id));
      // Only this source's own authors are reused, by exact name: a person is never merged on a name alone.
      const previous = new Map<string, string>();
      for (const item of authorships)
        if (myVersionIds.has(item.sourceVersionId)) {
          const author = state.authors.find((a) => a.id === item.authorId);
          if (author !== undefined && !previous.has(author.displayName))
            previous.set(author.displayName, author.id);
        }
      const primary =
        mine.find(({ version }) => authorships.some((a) => a.sourceVersionId === version.id))
          ?.version ?? mine[0]?.version;
      for (let i = authorships.length - 1; i >= 0; i--)
        if (myVersionIds.has((authorships[i] as AuthorshipRecord).sourceVersionId))
          authorships.splice(i, 1);
      if (primary !== undefined)
        ((names as readonly string[] | null) ?? []).forEach((displayName, position) => {
          let authorId = previous.get(displayName);
          if (authorId === undefined) {
            authorId = `A-${editId}-${position + 1}`;
            const created: AuthorRecord = {
              recordVersion: "library-record.v1",
              id: authorId,
              displayName,
              orcids: [],
              aliases: [],
              provenance: { importId: "", origin: `person:${editId}` },
            };
            authors.push(created);
          }
          authorships.push({
            recordVersion: "library-record.v1",
            id: `AS-${editId}-${position + 1}`,
            sourceVersionId: primary.id,
            authorId,
            position: position + 1,
            role: AUTHOR_ROLE.author,
            provenance: { importId: "", origin: `person:${editId}` },
          });
        });
    }
    return next;
  });
  return { ...state, sources, versions, authors, authorships };
}

// ------------------------------------------------------------------------------- reading values

const yearOf = (issued: string | undefined): string | undefined =>
  issued === undefined ? undefined : /^\d{4}/.exec(issued)?.[0];

/**
 * What a source says now, in the editor's fields (edits already folded in `state`). A field the
 * record does not state is absent.
 */
export function sourceFieldsInForce(
  state: Pick<CatalogState, "sources" | "versions" | "authors" | "authorships">,
  sourceId: string,
): Partial<Record<SourceEditField, string | readonly string[]>> {
  const source = state.sources.find((item) => item.id === sourceId);
  if (source === undefined) return {};
  const versions = state.versions.filter((version) => version.sourceId === sourceId);
  const versionIds = new Set(versions.map((version) => version.id));
  const primary = versions.find((version) =>
    state.authorships.some((a) => a.sourceVersionId === version.id),
  );
  const names = state.authorships
    .filter((a) => a.sourceVersionId === primary?.id && versionIds.has(a.sourceVersionId))
    .sort((a, b) => a.position - b.position)
    .flatMap((a) => {
      const author = state.authors.find((candidate) => candidate.id === a.authorId);
      return author === undefined ? [] : [author.displayName];
    });
  const first = <
    K extends "abstract" | "container" | "volume" | "pages" | "publisher" | "entryType",
  >(
    key: K,
  ): string | undefined => versions.find((v) => v[key] !== undefined)?.[key];
  const id = (scheme: string) => source.externalIds.find((a) => a.scheme === scheme)?.value;
  const found: Partial<Record<SourceEditField, string | readonly string[] | undefined>> = {
    title: source.title === "" ? undefined : source.title,
    authors: names.length === 0 ? undefined : names,
    year: yearOf(versions.find((v) => v.issued !== undefined)?.issued),
    container: first("container"),
    doi: id("doi"),
    isbn: id("isbn"),
    issn: id("issn"),
    url: id("url"),
    abstract: first("abstract"),
    volume: first("volume"),
    pages: first("pages"),
    publisher: first("publisher"),
    entryType: first("entryType"),
  };
  return Object.fromEntries(
    Object.entries(found).filter(([, value]) => value !== undefined),
  ) as Partial<Record<SourceEditField, string | readonly string[]>>;
}

/** The same value, whatever its container: text equals text, a list equals a list of the same items. */
export const sameEditValue = (a: SourceEditValue | undefined, b: SourceEditValue | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The fields a person's edits changed from what the record originally said, with who and when of the
 * latest edit. An edit back to the original value is not typed.
 */
export function typedBySourceEdits(
  edits: readonly SourceEditRecord[],
  sourceId: string,
): { fields: SourceEditField[]; actor: string; ts: string; actionId: string } | undefined {
  const mine = orderedSourceEdits(edits).filter((edit) => edit.sourceId === sourceId);
  if (mine.length === 0) return undefined;
  const original = new Map<SourceEditField, SourceEditValue>();
  const now = new Map<SourceEditField, SourceEditValue>();
  for (const edit of mine)
    for (const change of edit.changes) {
      if (!original.has(change.field)) original.set(change.field, change.from);
      now.set(change.field, change.to);
    }
  const fields = [...now.keys()].filter(
    (field) => !sameEditValue(original.get(field), now.get(field)),
  );
  if (fields.length === 0) return undefined;
  const last = mine[mine.length - 1] as SourceEditRecord;
  return { fields: fields.sort(), actor: last.actor.id, ts: last.ts, actionId: last.id };
}

// ----------------------------------------------------------------------------------- the history

/** Every edit of one reference, oldest first, one line per field changed. */
export function sourceEditHistory(
  edits: readonly SourceEditRecord[],
  sourceId: string,
): SourceEditHistoryEntry[] {
  return orderedSourceEdits(edits)
    .filter((edit) => edit.sourceId === sourceId)
    .flatMap((edit) =>
      edit.changes.map((change) => ({
        editId: edit.id,
        field: change.field,
        from: change.from,
        to: change.to,
        actor: edit.actor.id,
        at: edit.ts,
      })),
    );
}

// ----------------------------------------------------------------------------------- the writing

export interface SourceEditOutcome {
  readonly accepted: boolean;
  readonly editId?: string;
  readonly problems: readonly string[];
}

/** Commit one edit as its own recoverable transaction. */
export async function recordSourceEdit(
  root: string,
  draft: {
    readonly sourceId: string;
    readonly actor: { readonly id: string };
    readonly ts: string;
    readonly changes: readonly SourceEditChange[];
  },
): Promise<SourceEditOutcome> {
  if (draft.actor.id.trim() === "")
    return { accepted: false, problems: ["an edit needs the person who made it"] };
  if (draft.changes.length === 0) return { accepted: false, problems: ["nothing to change"] };
  const counters = new Counters();
  counters.seed("SE", idsOnDisk(root, SOURCE_EDIT_DIRECTORY));
  const id = counters.next("SE");
  const record: SourceEditRecord = {
    recordVersion: 1,
    id,
    sourceId: draft.sourceId,
    actor: { id: draft.actor.id },
    ts: draft.ts,
    by: "person",
    changes: draft.changes,
  };
  const invalid = validateSourceEditRecord(record);
  if (invalid.length > 0)
    return { accepted: false, problems: invalid.map((p) => `${p.path} ${p.message}`) };
  const path = `${SOURCE_EDIT_DIRECTORY}/${id}.json`;
  const file = asBytes(record);
  const digest = sha256Hex(canonicalJson(record));
  const transactionId = `tx-${digest.slice(7, 19)}`;
  const eventId = `ev-${digest.slice(19, 31)}`;
  const note = `person edit of ${draft.sourceId}: ${draft.changes.map((c) => c.field).join(", ")} (${id})`;
  const event = {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: eventId,
    ts: record.ts,
    type: EVENT_TYPE.derivation,
    activity: {
      kind: ACTIVITY_KIND.extraction,
      instrument: "library.source-edit.v1",
      capabilityVersion: "library.adr0057",
    },
    used: [],
    generated: [{ kind: "source" as const, id: record.sourceId }],
    agent: { id: record.actor.id },
    outcome: "success",
    note,
  };
  const transaction: TransactionRecord = {
    schemaVersion: 1,
    transactionId,
    phase: TRANSACTION_PHASE.commit,
    ts: record.ts,
    author: { id: record.actor.id },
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
    note,
  };
  const admission = await new FileLedger(root).commitTransaction({
    transaction,
    event,
    contents: { [path]: file.bytes },
  });
  return admission.accepted
    ? { accepted: true, editId: id, problems: [] }
    : { accepted: false, problems: [...admission.problems] };
}
