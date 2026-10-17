import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FileLedger, sha256Hex } from "./engine.js";
import { revisionHash, type TransactionRecord } from "./transactions.js";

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
  root = join(tmpdir(), `m1-export-src-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(`${root}-export`, { recursive: true, force: true });
});

describe("exportReadable (portable without Pi, §11.3/§12.2)", () => {
  it("produces a self-describing package a fresh ledger can reopen", async () => {
    const claimBytes = `${JSON.stringify(
      { schemaVersion: 1, kind: "claim", id: "C-0001", text: "portable" },
      null,
      2,
    )}\n`;
    const tx: TransactionRecord = {
      schemaVersion: 1,
      transactionId: "tx-a",
      phase: "commit",
      ts: "2026-10-17T12:00:00Z",
      author: { id: "agent-1" },
      baseRevisions: [
        {
          entity: { kind: "claim", id: "C-0001" },
          revision: "r",
          canonicalHash: revisionHash(JSON.parse(claimBytes)),
          byteHash: sha256Hex(claimBytes),
          canonicalization: "canonical-json.v1",
        },
      ],
      changes: [
        {
          path: "claims/C-0001.json",
          operation: "create",
          newByteHash: sha256Hex(claimBytes),
          newCanonicalHash: revisionHash(JSON.parse(claimBytes)),
        },
      ],
      canonicalization: "canonical-json.v1",
      eventId: "ev-a",
    };
    const committed = await ledger.commitTransaction({
      transaction: tx,
      event: event("ev-a"),
      contents: { "claims/C-0001.json": claimBytes },
    });
    assert.equal(committed.accepted, true);

    const target = `${root}-export`;
    const result = await ledger.exportReadable(target);
    assert.deepEqual(result.problems, []);
    assert.equal(result.entities, 1);
    assert.equal(result.events, 1);

    // A human can read it: the README explains the layout without any tool.
    const readme = readFileSync(join(target, "README.txt"), "utf8");
    assert.match(readme, /events\.jsonl/);
    assert.match(readme, /append-only/i);
    assert.match(readme, /index/i);

    // The manifest hashes every exported file.
    const manifest = JSON.parse(readFileSync(join(target, "manifest.json"), "utf8")) as {
      files: Record<string, string>;
    };
    const eventsRel = "ledger/events.jsonl";
    assert.equal(
      manifest.files[eventsRel],
      sha256Hex(readFileSync(join(target, eventsRel), "utf8")),
    );

    // Round trip: a fresh ledger reopens the export and sees the same state.
    const reopened = new FileLedger(target);
    const reindexed = await reopened.reindex();
    assert.equal(reindexed.entities, 1);
    assert.equal(reindexed.events, 1);
    const drift = await reopened.check();
    assert.deepEqual(drift.drift, []);
    const lineage = await reopened.lineage("C-0001");
    assert.equal(lineage.length, 1);
    assert.ok(existsSync(join(target, "ledger/revisions")));
  });
});
