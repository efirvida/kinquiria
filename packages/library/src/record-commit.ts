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
import { asBytes, Counters, idsOnDisk } from "./admission.js";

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

export interface RecordProblem {
  readonly path: string;
  readonly message: string;
}

export interface Written {
  readonly accepted: boolean;
  /** The id given to the record; absent when it was refused. */
  readonly id?: string;
  readonly problems: readonly string[];
}

/** What every append-only record of a person's or a database's act states: its version, its id, when and by whom. */
export function actProblems(value: unknown): RecordProblem[] {
  const record = value as Record<string, unknown> | null;
  if (typeof record !== "object" || record === null)
    return [{ path: "", message: "must be an object" }];
  const problems: RecordProblem[] = [];
  if (record.recordVersion !== 1) problems.push({ path: "recordVersion", message: "must be 1" });
  for (const key of ["id", "ts"])
    if (typeof record[key] !== "string" || record[key] === "")
      problems.push({ path: key, message: "must be a non-empty string" });
  const actor = record.actor as { id?: unknown } | undefined;
  if (typeof actor?.id !== "string" || actor.id === "")
    problems.push({ path: "actor.id", message: "must be a non-empty string" });
  return problems;
}

/** One act at a time for each library: two passes that run together never take the same id. */
const turns = new Map<string, Promise<unknown>>();
export async function inTurn<T>(root: string, work: () => Promise<T>): Promise<T> {
  const mine = (turns.get(root) ?? Promise.resolve()).then(work, work);
  turns.set(root, mine);
  try {
    return await mine;
  } finally {
    if (turns.get(root) === mine) turns.delete(root);
  }
}

/** Give a new record the next id of its folder, check it, and commit it. */
export function appendRecord<
  R extends { readonly id: string; readonly ts: string; readonly actor: { readonly id: string } },
>(
  root: string,
  input: {
    readonly directory: string;
    /** The letters of its ids, e.g. `RC`. */
    readonly prefix: string;
    record(id: string): R;
    validate(value: unknown): readonly RecordProblem[];
    sourceIds(record: R): readonly string[];
    readonly instrument: string;
    readonly capabilityVersion: string;
    note(record: R): string;
  },
): Promise<Written> {
  return inTurn(root, async () => {
    const counters = new Counters();
    counters.seed(input.prefix, idsOnDisk(root, input.directory));
    const id = counters.next(input.prefix);
    const record = input.record(id);
    const invalid = input.validate(record);
    if (invalid.length > 0)
      return {
        accepted: false,
        problems: invalid.map((problem) => `${problem.path} ${problem.message}`),
      };
    const written = await commitRecordFile(root, {
      path: `${input.directory}/${id}.json`,
      record,
      sourceIds: input.sourceIds(record),
      actor: record.actor,
      instrument: input.instrument,
      capabilityVersion: input.capabilityVersion,
      note: input.note(record),
    });
    return written.accepted ? { ...written, id } : written;
  });
}
