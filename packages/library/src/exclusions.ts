/**
 * A source leaves a library's reading view, or comes back (ADR-0058).
 *
 * WHERE IT LIVES: `library/exclusions/EX-nnnn.json`, one append-only record per act, committed through
 * the ledger like a person's edit of a reference (ADR-0057). The records a provider or the file produced
 * (sources, versions, assets, authorships) are never opened for writing or removed: leaving the library
 * is a fact recorded beside them, with who, when and (optionally) why.
 *
 * HOW IT IS READ: `foldExclusions` lays the acts in force over the loaded records, the way
 * `foldSourceEdits` lays edits. A source whose latest act is `exclude` or `delete` and every record that
 * belongs to it (its descriptors, acquisitions, versions, assets, authorships, citation edges, mentions
 * and pending entries) is absent for every reader: the table, the detail, retrieval, bibliometrics,
 * the keyword index and admission, so an identifier the library no longer shows is free again.
 *
 * `exclude` is reversible: a later `restore` brings back the same source id with its edits and its PDF.
 * `delete` is the end of an excluded source that a person removed for good: the records stay on disk
 * (the log keeps the fact) and no `restore` follows it.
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

export const EXCLUSION_DIRECTORY = "library/exclusions";

export const EXCLUSION_OPS = ["exclude", "restore", "delete"] as const;
export type ExclusionOp = (typeof EXCLUSION_OPS)[number];

/** One act on one source. Never rewritten; a later act is a later record. */
export interface ExclusionRecord {
  readonly recordVersion: 1;
  readonly id: string;
  readonly sourceId: string;
  readonly op: ExclusionOp;
  readonly actor: { readonly id: string };
  readonly ts: string;
  /** Why, in the person's words; optional. */
  readonly reason?: string;
  /** The document to review the source became (`exclude`) or came back from (`restore`). */
  readonly inboxId?: string;
}

export function validateExclusionRecord(
  value: unknown,
): readonly { path: string; message: string }[] {
  const problems: { path: string; message: string }[] = [];
  const record = value as Partial<ExclusionRecord> | null;
  if (typeof record !== "object" || record === null)
    return [{ path: "", message: "must be an object" }];
  if (record.recordVersion !== 1) problems.push({ path: "recordVersion", message: "must be 1" });
  for (const key of ["id", "sourceId", "ts"] as const)
    if (typeof record[key] !== "string" || record[key] === "")
      problems.push({ path: key, message: "must be a non-empty string" });
  if (!(EXCLUSION_OPS as readonly unknown[]).includes(record.op))
    problems.push({ path: "op", message: "must be exclude, restore or delete" });
  if (typeof record.actor?.id !== "string" || record.actor.id === "")
    problems.push({ path: "actor.id", message: "must be a non-empty string" });
  if (record.reason !== undefined && typeof record.reason !== "string")
    problems.push({ path: "reason", message: "must be text" });
  if (record.inboxId !== undefined && typeof record.inboxId !== "string")
    problems.push({ path: "inboxId", message: "must be text" });
  return problems;
}

export function orderedExclusions(records: readonly ExclusionRecord[]): ExclusionRecord[] {
  const n = (id: string) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);
  return [...records].sort((a, b) => n(a.id) - n(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The act in force per source: the latest one. A source with no act is in the library. */
export function exclusionsInForce(
  records: readonly ExclusionRecord[],
): ReadonlyMap<string, ExclusionRecord> {
  const latest = new Map<string, ExclusionRecord>();
  for (const record of orderedExclusions(records)) latest.set(record.sourceId, record);
  return latest;
}

/** The sources that are out of the reading view now (excluded or deleted). */
export function hiddenSourceIds(records: readonly ExclusionRecord[]): ReadonlySet<string> {
  const hidden = new Set<string>();
  for (const [sourceId, record] of exclusionsInForce(records))
    if (record.op !== "restore") hidden.add(sourceId);
  return hidden;
}

type Foldable = Pick<
  CatalogState,
  "sources" | "versions" | "assets" | "authorships" | "edges" | "mentions" | "pending"
> & {
  readonly descriptors?: readonly { readonly sourceId: string }[];
  readonly acquisitions?: readonly { readonly sourceId: string }[];
};

/** The record state without the sources a person excluded and without what belongs to them. */
export function foldExclusions<S extends Foldable>(
  state: S,
  records: readonly ExclusionRecord[],
): S {
  const hidden = hiddenSourceIds(records);
  if (hidden.size === 0) return state;
  const versionIds = new Set(state.versions.filter((v) => hidden.has(v.sourceId)).map((v) => v.id));
  return {
    ...state,
    sources: state.sources.filter((x) => !hidden.has(x.id)),
    versions: state.versions.filter((x) => !hidden.has(x.sourceId)),
    assets: state.assets.filter((x) => !versionIds.has(x.sourceVersionId)),
    authorships: state.authorships.filter((x) => !versionIds.has(x.sourceVersionId)),
    edges: state.edges.filter(
      (x) => !hidden.has(x.citedSourceId) && !versionIds.has(x.citingVersionId),
    ),
    mentions: state.mentions.filter(
      (x) => x.citingVersionId === undefined || !versionIds.has(x.citingVersionId),
    ),
    pending: state.pending.filter(
      (x) => x.citingVersionId === undefined || !versionIds.has(x.citingVersionId),
    ),
    ...(state.descriptors === undefined
      ? {}
      : { descriptors: state.descriptors.filter((x) => !hidden.has(x.sourceId)) }),
    ...(state.acquisitions === undefined
      ? {}
      : { acquisitions: state.acquisitions.filter((x) => !hidden.has(x.sourceId)) }),
  };
}

/** The id the next act will get in this library: read before the act, so a document can name it. */
export function nextExclusionId(root: string): string {
  const counters = new Counters();
  counters.seed("EX", idsOnDisk(root, EXCLUSION_DIRECTORY));
  return counters.next("EX");
}

export interface ExclusionOutcome {
  readonly accepted: boolean;
  readonly exclusionId?: string;
  readonly problems: readonly string[];
}

/** Commit one act as its own recoverable transaction. */
export async function recordExclusion(
  root: string,
  draft: {
    readonly sourceId: string;
    readonly op: ExclusionOp;
    readonly actor: { readonly id: string };
    readonly ts: string;
    readonly reason?: string;
    readonly inboxId?: string;
    /** The id to give the record, from `nextExclusionId`; the record takes the next free one otherwise. */
    readonly id?: string;
  },
): Promise<ExclusionOutcome> {
  if (draft.actor.id.trim() === "")
    return { accepted: false, problems: ["an exclusion needs the person who made it"] };
  const counters = new Counters();
  counters.seed("EX", idsOnDisk(root, EXCLUSION_DIRECTORY));
  const id = draft.id ?? counters.next("EX");
  const reason = draft.reason?.trim();
  const record: ExclusionRecord = {
    recordVersion: 1,
    id,
    sourceId: draft.sourceId,
    op: draft.op,
    actor: { id: draft.actor.id },
    ts: draft.ts,
    ...(reason === undefined || reason === "" ? {} : { reason }),
    ...(draft.inboxId === undefined ? {} : { inboxId: draft.inboxId }),
  };
  const invalid = validateExclusionRecord(record);
  if (invalid.length > 0)
    return { accepted: false, problems: invalid.map((p) => `${p.path} ${p.message}`) };
  const path = `${EXCLUSION_DIRECTORY}/${id}.json`;
  const file = asBytes(record);
  const digest = sha256Hex(canonicalJson(record));
  const transactionId = `tx-${digest.slice(7, 19)}`;
  const eventId = `ev-${digest.slice(19, 31)}`;
  const note = `${draft.op} of ${draft.sourceId} by a person (${id})`;
  const event = {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: eventId,
    ts: record.ts,
    type: EVENT_TYPE.derivation,
    activity: {
      kind: ACTIVITY_KIND.extraction,
      instrument: "library.exclusion.v1",
      capabilityVersion: "library.adr0058",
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
    ? { accepted: true, exclusionId: id, problems: [] }
    : { accepted: false, problems: [...admission.problems] };
}
