/** One transaction by a person, and its event: every record that is made or changed together, or none. */
import { randomUUID } from "node:crypto";
import type { ActivityKind, EntityKind, EntityRef } from "@kinquiria/core";
import { type FileLedger, sha256Hex } from "./engine.js";
import { ClaimRefusal } from "./refusal.js";
import { CANONICALIZATION_VERSION, revisionHash } from "./transactions.js";

export interface ClaimActor {
  readonly actor: string;
  readonly now: Date;
}
export interface RecordChange {
  readonly kind: EntityKind;
  readonly record: Record<string, unknown> & { readonly id: string };
  /** The hash of the bytes it replaces; absent for a new record. */
  readonly base?: string | undefined;
}

export const bytesOf = (record: object): string => `${JSON.stringify(record, null, 2)}\n`;

/** Gives the hash of the bytes of the first record. */
export async function commitRecords(
  ledger: FileLedger,
  { actor, now }: ClaimActor,
  activity: { readonly kind: ActivityKind; readonly instrument: string },
  changes: readonly [RecordChange, ...RecordChange[]],
  used: readonly EntityRef[] = [],
): Promise<string> {
  const files = changes.map(({ kind, record, base }) => {
    const bytes = bytesOf(record);
    return {
      bytes,
      ref: { kind, id: record.id },
      change: {
        path: `${kind}s/${record.id}.json`,
        operation: base === undefined ? ("create" as const) : ("replace" as const),
        ...(base === undefined ? {} : { baseByteHash: base }),
        newByteHash: sha256Hex(bytes),
        newCanonicalHash: revisionHash(record),
      },
    };
  });
  const id = `tx-${randomUUID()}`;
  const ts = now.toISOString();
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: id,
      phase: "commit",
      ts,
      author: { id: actor },
      baseRevisions: [],
      canonicalization: CANONICALIZATION_VERSION,
      eventId: id,
      changes: files.map(({ change }) => change),
    },
    event: {
      schemaVersion: 1,
      id,
      ts,
      type: "derivation",
      activity: { ...activity, capabilityVersion: "1" },
      used,
      generated: files.map(({ ref }) => ref),
      agent: { id: actor },
      outcome: "success",
    },
    contents: Object.fromEntries(files.map(({ change, bytes }) => [change.path, bytes])),
  });
  if (!result.accepted) throw new ClaimRefusal(result.problems.join("; "));
  return sha256Hex(bytesOf(changes[0].record));
}
