// Shared fixture write path, extracted unchanged from the original runner.
import { revisionHash, sha256Hex } from "../../packages/ledger/dist/index.js";

export function panelChecks(reviews) {
  return reviews.flatMap((r, i) => r.judgements.map((j, k) => ({ schemaVersion: 1, kind: "check", id: `CHK-${i + 1}-${k + 1}`, subject: j.subject, dimension: j.dimension, inputs: [], procedure: { id: "e2e-panel", version: "1" }, performedBy: { id: `R${i + 1}`, exposure: r.separation.exposure }, outcome: j.outcome, reason: j.reason, limitations: j.limitations })));
}

export async function commitFixture(ledger, records, id) {
  const ts = "2026-10-25T12:00:00Z";
  const rows = records.map(r => ({ ...r, bytes: JSON.stringify(r.record) + "\n" }));
  const result = await ledger.commitTransaction({ transaction: { schemaVersion: 1, transactionId: id, phase: "commit", ts, author: { id: "fixture" }, baseRevisions: [], canonicalization: "canonical-json.v1", eventId: id, changes: rows.map(r => ({ path: r.path, operation: "create", newByteHash: sha256Hex(r.bytes), newCanonicalHash: revisionHash(r.record) })) }, event: { schemaVersion: 1, id, ts, type: "derivation", activity: { kind: "synthesis", instrument: "e2e-fixture", capabilityVersion: "1" }, used: [], generated: rows.map(r => ({ kind: r.record.kind, id: r.record.id })), agent: { id: "fixture" }, outcome: "success" }, contents: Object.fromEntries(rows.map(r => [r.path, r.bytes])) });
  if (!result.accepted) throw Error("fixture transaction rejected");
  await ledger.reindex();
}
