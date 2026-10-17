import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { EntityRef } from "@gentle-science/core";
import { FileLedger } from "./engine.js";
import {
  CANONICALIZATION_VERSION,
  type FileChange,
  revisionHash,
  TRANSACTION_PHASE,
  type TransactionRecord,
} from "./transactions.js";

const claimRef: EntityRef = { kind: "claim", id: "C-0001" };

function sha256(bytes: string): string {
  return `sha256:${createHash("sha256").update(bytes, "utf8").digest("hex")}`;
}

function fileBytes(text: string, id = "C-0001"): string {
  const content: Record<string, unknown> = {
    schemaVersion: 1,
    kind: "claim",
    id,
    text,
    questionIds: ["Q-0001"],
  };
  content.canonicalHash = revisionHash(content);
  return `${JSON.stringify(content, null, 2)}\n`;
}

function change(input: {
  operation: "create" | "replace";
  path: string;
  newBytes: string;
  baseByteHash?: string;
}): FileChange {
  return {
    path: input.path,
    operation: input.operation,
    newByteHash: sha256(input.newBytes),
    newCanonicalHash: revisionHash(JSON.parse(input.newBytes)),
    ...(input.baseByteHash !== undefined ? { baseByteHash: input.baseByteHash } : {}),
  };
}

function tx(input: {
  txId: string;
  changes: readonly FileChange[];
  eventId: string;
}): TransactionRecord {
  return {
    schemaVersion: 1,
    transactionId: input.txId,
    phase: TRANSACTION_PHASE.commit,
    ts: "2026-10-17T12:00:00Z",
    author: { id: "agent-1", session: "ses-77" },
    baseRevisions: input.changes.map((c) => ({
      entity: claimRef,
      revision: "C-0001@2",
      canonicalHash: c.newCanonicalHash as string,
      byteHash: c.newByteHash as string,
      canonicalization: CANONICALIZATION_VERSION,
    })),
    changes: [...input.changes],
    canonicalization: CANONICALIZATION_VERSION,
    eventId: input.eventId,
  };
}

function event(id: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    ts: "2026-10-17T12:00:01Z",
    type: "derivation",
    activity: { kind: "synthesis", instrument: "test.harness@0.1.0", capabilityVersion: "0.1.0" },
    used: [],
    generated: [{ kind: "claim", id: "C-0001" }],
    agent: { id: "agent-1" },
    outcome: "success",
  };
}

let root: string;
let ledger: FileLedger;

beforeEach(() => {
  root = join(tmpdir(), `m1-ledger-reindex-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("Ledger contract surface", () => {
  it("exposes the entity kinds and outcomes it recognises", async () => {
    assert.ok(ledger.entityKinds.length >= 12);
    assert.deepEqual([...ledger.outcomes].sort(), ["fail", "inconclusive", "not_run", "pass"]);
  });
});

describe("reindex (rebuildable, idempotent, never authoritative)", () => {
  it("rebuilds counts from committed transactions and events", async () => {
    const first = fileBytes("first revision");
    await ledger.commitTransaction({
      transaction: tx({
        txId: "tx-a",
        changes: [change({ operation: "create", path: "claims/C-0001.json", newBytes: first })],
        eventId: "ev-a",
      }),
      event: event("ev-a"),
      contents: { "claims/C-0001.json": first },
    });
    const second = fileBytes("second revision");
    await ledger.commitTransaction({
      transaction: tx({
        txId: "tx-b",
        changes: [
          change({
            operation: "replace",
            path: "claims/C-0001.json",
            newBytes: second,
            baseByteHash: sha256(first),
          }),
        ],
        eventId: "ev-b",
      }),
      event: event("ev-b"),
      contents: { "claims/C-0001.json": second },
    });
    const result = await ledger.reindex();
    assert.deepEqual(result.problems, []);
    assert.equal(result.entities, 1);
    assert.equal(result.events, 2);
    // The index holds the latest admitted revision, not just any.
    const entity = ledger.indexedEntity("claims/C-0001.json");
    assert.ok(entity, "the indexed entity exists");
    assert.equal(entity.byteHash, sha256(second));
    // Idempotent: a second rebuild yields the same result.
    const again = await ledger.reindex();
    assert.equal(again.entities, result.entities);
    assert.equal(again.events, result.events);
    assert.deepEqual(again.problems, []);
  });

  it("indexes only committed transactions, never prepared ones", async () => {
    const first = fileBytes("first revision");
    await ledger.commitTransaction({
      transaction: tx({
        txId: "tx-seed",
        changes: [change({ operation: "create", path: "claims/C-0001.json", newBytes: first })],
        eventId: "ev-seed",
      }),
      event: event("ev-seed"),
      contents: { "claims/C-0001.json": first },
    });
    const next = fileBytes("prepared only");
    await ledger.commitTransactionUntil(
      {
        transaction: tx({
          txId: "tx-pending",
          changes: [
            change({
              operation: "replace",
              path: "claims/C-0001.json",
              newBytes: next,
              baseByteHash: sha256(first),
            }),
          ],
          eventId: "ev-pending",
        }),
        event: event("ev-pending"),
        contents: { "claims/C-0001.json": next },
      },
      "prepare",
    );
    const result = await ledger.reindex();
    assert.equal(result.entities, 1);
    assert.equal(result.events, 1, "the prepared transaction's event is not in the log yet");
    assert.equal(ledger.indexedEntity("claims/C-0001.json")?.byteHash, sha256(first));
  });

  it("refuses to index truncated event lines and reports them", async () => {
    const first = fileBytes("first revision");
    await ledger.commitTransaction({
      transaction: tx({
        txId: "tx-a",
        changes: [change({ operation: "create", path: "claims/C-0001.json", newBytes: first })],
        eventId: "ev-a",
      }),
      event: event("ev-a"),
      contents: { "claims/C-0001.json": first },
    });
    const valid = readFileSync(join(root, "ledger/events.jsonl"), "utf8");
    writeFileSync(join(root, "ledger/events.jsonl"), `${valid}{"id":"ev-broken","partial`, "utf8");
    const result = await ledger.reindex();
    assert.equal(result.events, 1, "only parseable events are indexed");
    assert.ok(result.problems.length >= 1);
    assert.match(result.problems.join("\n"), /truncated|unparseable/i);
  });

  it("indexes the last admitted revision, never drifted live bytes", async () => {
    const first = fileBytes("first revision");
    await ledger.commitTransaction({
      transaction: tx({
        txId: "tx-a",
        changes: [change({ operation: "create", path: "claims/C-0001.json", newBytes: first })],
        eventId: "ev-a",
      }),
      event: event("ev-a"),
      contents: { "claims/C-0001.json": first },
    });
    const tampered = fileBytes("tampered by hand");
    writeFileSync(join(root, "claims/C-0001.json"), tampered);
    const result = await ledger.reindex();
    assert.equal(ledger.indexedEntity("claims/C-0001.json")?.byteHash, sha256(first));
    assert.ok(
      result.problems.some((p) => /drift|diverge|mismatch/i.test(p)),
      "the drift is reported",
    );
  });

  it("reports a committed entity whose file is missing", async () => {
    const first = fileBytes("first revision");
    await ledger.commitTransaction({
      transaction: tx({
        txId: "tx-a",
        changes: [change({ operation: "create", path: "claims/C-0001.json", newBytes: first })],
        eventId: "ev-a",
      }),
      event: event("ev-a"),
      contents: { "claims/C-0001.json": first },
    });
    rmSync(join(root, "claims/C-0001.json"));
    const result = await ledger.reindex();
    assert.ok(result.problems.some((p) => /missing/i.test(p)));
  });

  it("refreshes the watermark after a rebuild", async () => {
    const first = fileBytes("first revision");
    await ledger.commitTransaction({
      transaction: tx({
        txId: "tx-a",
        changes: [change({ operation: "create", path: "claims/C-0001.json", newBytes: first })],
        eventId: "ev-a",
      }),
      event: event("ev-a"),
      contents: { "claims/C-0001.json": first },
    });
    const before = ledger.watermark();
    assert.equal(before.eventCount, 1);
    await ledger.reindex();
    const after = ledger.watermark();
    assert.equal(after.eventCount, 1);
    assert.equal(after.lastTransactionId, "tx-a");
    assert.ok(existsSync(join(root, "ledger/index/watermark.json")));
  });

  it("works on an empty ledger", async () => {
    const result = await ledger.reindex();
    assert.equal(result.entities, 0);
    assert.equal(result.events, 0);
    assert.deepEqual(result.problems, []);
  });
});
