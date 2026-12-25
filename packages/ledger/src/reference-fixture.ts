/** A reference in a ledger, for the tests of what rests on it. Not a test file. */
import { FileLedger, sha256Hex } from "./engine.js";
import { ClaimRefusal } from "./refusal.js";
import { revisionHash } from "./transactions.js";

/** A reference as the library admits it: its file names no kind, the event of its import does. */
export async function admitReference(
  root: string,
  title: string,
  base?: string,
  sourceId = "S-0001",
): Promise<string> {
  const bytes = JSON.stringify({ recordVersion: "library-record.v1", id: sourceId, title });
  const path = `library/sources/${sourceId}.json`;
  const id = `tx-${title}`;
  const result = await new FileLedger(root).commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: id,
      phase: "commit",
      ts: "2026-12-24T10:00:00Z",
      author: { id: "ana" },
      baseRevisions: [],
      canonicalization: "canonical-json.v1",
      eventId: id,
      changes: [
        {
          path,
          operation: base === undefined ? "create" : "replace",
          ...(base === undefined ? {} : { baseByteHash: base }),
          newByteHash: sha256Hex(bytes),
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id,
      ts: "2026-12-24T10:00:00Z",
      type: "derivation",
      activity: { kind: "extraction", instrument: "fixture", capabilityVersion: "1" },
      used: [],
      generated: [{ kind: "source", id: sourceId }],
      agent: { id: "ana" },
      outcome: "success",
    },
    contents: { [path]: bytes },
  });
  if (!result.accepted) throw new ClaimRefusal(result.problems.join("; "));
  return sha256Hex(bytes);
}
