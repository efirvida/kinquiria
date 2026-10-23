import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FileLedger, sha256Hex } from "./engine.js";
import {
  CANONICALIZATION_VERSION,
  revisionHash,
  TRANSACTION_PHASE,
  type TransactionRecord,
} from "./transactions.js";

function eventNamed(id: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    ts: "2026-10-23T12:00:00Z",
    type: "verification",
    activity: { kind: "verification", instrument: "test.lock@0.1.0", capabilityVersion: "0.1.0" },
    used: [{ kind: "claim", id: "C-0001" }],
    generated: [],
    agent: { id: "agent-1" },
    outcome: "success",
  };
}

function claimCreate(txId: string): {
  transaction: TransactionRecord;
  event: Record<string, unknown>;
  contents: Record<string, string>;
} {
  const content: Record<string, unknown> = { schemaVersion: 1, kind: "claim", id: "C-0001" };
  content.canonicalHash = revisionHash(content);
  const bytes = `${JSON.stringify(content, null, 2)}\n`;
  const path = "claims/C-0001.json";
  return {
    transaction: {
      schemaVersion: 1,
      transactionId: txId,
      phase: TRANSACTION_PHASE.commit,
      ts: "2026-10-23T12:00:00Z",
      author: { id: "agent-1" },
      baseRevisions: [],
      changes: [
        {
          path,
          operation: "create",
          newByteHash: sha256Hex(bytes),
          newCanonicalHash: revisionHash(content),
        },
      ],
      canonicalization: CANONICALIZATION_VERSION,
      eventId: `ev-${txId}`,
    },
    event: {
      ...eventNamed(`ev-${txId}`),
      type: "derivation",
      generated: [{ kind: "claim", id: "C-0001" }],
    },
    contents: { [path]: bytes },
  };
}

/** Every file under the ledger root, for a "nothing was written" comparison. */
function tree(dir: string): readonly string[] {
  return (readdirSync(dir, { recursive: true }) as string[]).sort();
}

let root: string;
let ledger: FileLedger;
let holder: ChildProcess | undefined;
const lockPath = (): string => join(root, "ledger/writer.lock");

function holdLock(pid: number, host = hostname()): void {
  writeFileSync(
    lockPath(),
    `${JSON.stringify({ pid, hostname: host, acquiredAt: "2026-10-23T11:59:00Z" })}\n`,
  );
}

beforeEach(() => {
  mkdirSync("tmp", { recursive: true });
  root = mkdtempSync("tmp/ledger-lock-test-");
  ledger = new FileLedger(root);
});

afterEach(() => {
  holder?.kill();
  holder = undefined;
  rmSync(root, { recursive: true, force: true });
});

describe("append validation (#20)", () => {
  it("rejects an invalid event with every problem listed, writing nothing", async () => {
    const before = tree(root);
    const result = await ledger.append({
      schemaVersion: 1,
      id: "",
      ts: "not a date",
      type: "guess",
      activity: { kind: "dreaming", instrument: "", capabilityVersion: "" },
      used: "C-0001",
      generated: [{ kind: "planet", id: "" }],
      agent: {},
      outcome: "maybe",
      note: 7,
    });
    assert.equal(result.accepted, false);
    assert.deepEqual(result.problems, [
      "$.id: must be a non-empty string",
      "$.ts: must be a parseable ISO 8601 timestamp",
      "$.type: unknown event type: guess",
      "$.activity.kind: unknown activity kind: dreaming",
      "$.activity.instrument: must identify the capability, for example evidence.extract_claims@1.2.0",
      "$.activity.capabilityVersion: must be a version string",
      "$.used: must be an array of entity references",
      "$.generated[0].kind: unknown entity kind: planet",
      "$.generated[0].id: must be a non-empty string",
      "$.agent.id: must be a non-empty string",
      "$.outcome: unknown outcome: maybe",
      "$.note: must be a string when present",
    ]);
    assert.deepEqual(tree(root), before);
  });
});

describe("exclusive writer lock (#20)", () => {
  it("refuses every write while another live process holds the lock, writing nothing", async () => {
    holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    holdLock(holder.pid as number);
    const before = tree(root);

    const appended = await ledger.append(eventNamed("ev-1"));
    const committed = await ledger.commitTransaction(claimCreate("tx-1"));
    const recovered = await ledger.recoverInterrupted("tx-1");
    const repaired = ledger.repairTruncatedTail();
    const restored = ledger.restoreFromSnapshot("tx-1", "claims/C-0001.json");

    assert.equal(appended.accepted, false);
    assert.equal(committed.accepted, false);
    assert.equal(recovered.action, "not-admitted");
    assert.equal(restored.restored, false);
    for (const problems of [
      appended.problems,
      committed.problems,
      recovered.problems,
      repaired.problems,
      restored.problems,
    ]) {
      assert.equal(problems.length, 1);
      assert.match(problems[0] as string, new RegExp(`another writer \\(pid ${holder.pid}`));
    }
    assert.deepEqual(tree(root), before);
  });

  it("refuses a stale lock left by a dead process and says how to clear it", async () => {
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    holdLock(dead);
    const result = await ledger.append(eventNamed("ev-1"));
    assert.equal(result.accepted, false);
    assert.match(result.problems[0] as string, new RegExp(`stale writer lock: pid ${dead}`));
    assert.match(result.problems[0] as string, /remove ledger\/writer\.lock/);
    assert.ok(existsSync(lockPath()), "a stale lock is reported, never taken over");
    assert.equal(ledger.eventLines().length, 0);
  });

  it("refuses a lock held on another host, whose liveness it cannot check", async () => {
    holdLock(1, "another-host");
    const result = await ledger.append(eventNamed("ev-1"));
    assert.equal(result.accepted, false);
    assert.match(result.problems[0] as string, /pid 1 on host another-host/);
  });

  it("refuses an unreadable lock instead of guessing", async () => {
    writeFileSync(lockPath(), "");
    const result = await ledger.append(eventNamed("ev-1"));
    assert.equal(result.accepted, false);
    assert.match(result.problems[0] as string, /unreadable writer lock/);
  });

  it("releases the lock after each write, so writes in sequence succeed", async () => {
    assert.equal((await ledger.commitTransaction(claimCreate("tx-1"))).accepted, true);
    assert.equal(existsSync(lockPath()), false);
    assert.equal((await ledger.append(eventNamed("ev-1"))).accepted, true);
    assert.equal((await ledger.append(eventNamed("ev-2"))).accepted, true);
    assert.equal(existsSync(lockPath()), false);
    assert.equal(ledger.eventLines().length, 3);
  });

  it("lets readers proceed while a writer holds the lock, without touching it", async () => {
    assert.equal((await ledger.commitTransaction(claimCreate("tx-1"))).accepted, true);
    holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    holdLock(holder.pid as number);
    const before = tree(root);
    const drift = await ledger.check();
    const reindexed = await ledger.reindex();
    assert.deepEqual(drift.drift, []);
    assert.equal(reindexed.entities, 1);
    assert.deepEqual(tree(root), before);
  });
});
