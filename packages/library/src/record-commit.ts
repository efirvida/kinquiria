/**
 * Commit one new record file as its own recoverable transaction: the shared last step of the
 * append-only records a person or a database adds beside the imported ones (edits, enrichments).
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
import { asBytes } from "./admission.js";

export async function commitRecordFile(
  root: string,
  input: {
    readonly path: string;
    readonly record: { readonly ts: string; readonly sourceId?: string };
    /** The references the record is about, when it is not the one it names. */
    readonly sourceIds?: readonly string[];
    readonly actor: { readonly id: string };
    /** Names the kind of record in the ledger event, e.g. `library.source-edit.v1`. */
    readonly instrument: string;
    readonly capabilityVersion: string;
    readonly note: string;
  },
): Promise<{ readonly accepted: boolean; readonly problems: readonly string[] }> {
  const { path, record, actor, note } = input;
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
      instrument: input.instrument,
      capabilityVersion: input.capabilityVersion,
    },
    used: [],
    generated: (input.sourceIds ?? (record.sourceId === undefined ? [] : [record.sourceId])).map(
      (id) => ({ kind: "source" as const, id }),
    ),
    agent: { id: actor.id },
    outcome: "success",
    note,
  };
  const transaction: TransactionRecord = {
    schemaVersion: 1,
    transactionId,
    phase: TRANSACTION_PHASE.commit,
    ts: record.ts,
    author: { id: actor.id },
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
  return { accepted: admission.accepted, problems: [...admission.problems] };
}
