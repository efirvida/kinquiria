import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FileLedger } from "./engine.js";
import {
  CANONICALIZATION_VERSION,
  type FileChange,
  revisionHash,
  TRANSACTION_PHASE,
  type TransactionRecord,
} from "./transactions.js";

function sha256(bytes: string): string {
  return `sha256:${createHash("sha256").update(bytes, "utf8").digest("hex")}`;
}

function claimBytes(id: string, revision: number): string {
  const content: Record<string, unknown> = {
    schemaVersion: 1,
    kind: "claim",
    id,
    text: `${id} revision ${revision}`,
    questionIds: ["Q-0001"],
  };
  content.canonicalHash = revisionHash(content);
  return `${JSON.stringify(content, null, 2)}\n`;
}

function minuteStamp(step: number): string {
  return `2026-10-17T12:${String(Math.floor(step / 60)).padStart(2, "0")}:${String(step % 60).padStart(2, "0")}Z`;
}

function eventAt(id: string, step: number, claimId = "C-0001"): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    ts: minuteStamp(step),
    type: "derivation",
    activity: { kind: "synthesis", instrument: "test.harness@0.1.0", capabilityVersion: "0.1.0" },
    used: [{ kind: "claim", id: claimId }],
    generated: [],
    agent: { id: "agent-1" },
    outcome: "success",
    note: id,
  };
}

function transactionAt(
  txId: string,
  step: number,
  id: string,
  changes: readonly FileChange[],
): TransactionRecord {
  return {
    schemaVersion: 1,
    transactionId: txId,
    phase: TRANSACTION_PHASE.commit,
    ts: minuteStamp(step),
    author: { id: "agent-1", session: "ses-77" },
    baseRevisions: changes.flatMap((c) =>
      c.newByteHash === undefined
        ? []
        : [
            {
              entity: { kind: "claim" as const, id },
              revision: `${id}@1`,
              canonicalHash: c.newCanonicalHash as string,
              byteHash: c.newByteHash,
              canonicalization: CANONICALIZATION_VERSION,
            },
          ],
    ),
    changes: [...changes],
    canonicalization: CANONICALIZATION_VERSION,
    eventId: `ev-${txId}`,
  };
}

/** Deterministic PRNG so a failing seed reproduces exactly. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

let root: string;

beforeEach(() => {
  root = join(tmpdir(), `m1-index-rebuild-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * Random but valid history over 2-5 claim paths: create, replace on the exact
 * previous bytes, delete, recreate (unless `recreate` is false: a path stays
 * deleted), and event-only appends. Every revision has unique bytes. Returns
 * the number of operations performed.
 */
async function generateHistory(ledger: FileLedger, seed: number, recreate = true): Promise<number> {
  const random = mulberry32(seed);
  const pathCount = 2 + Math.floor(random() * 4);
  const live = new Map<string, string>();
  const retired = new Set<string>();
  let revision = 0;
  const operations = 6 + Math.floor(random() * 10);
  for (let step = 1; step <= operations; step++) {
    const n = 1 + Math.floor(random() * pathCount);
    const id = `C-${String(n).padStart(4, "0")}`;
    const path = `claims/${id}.json`;
    const txId = `tx-${step}`;
    const roll = random();
    const current = live.get(path);
    if (roll < 0.2 || retired.has(path)) {
      const result = await ledger.append(eventAt(`ev-only-${step}`, step, id));
      assert.equal(result.accepted, true, `seed ${seed}: ${result.problems.join("; ")}`);
      continue;
    }
    let changes: FileChange[];
    let contents: Record<string, string> = {};
    if (current === undefined) {
      const bytes = claimBytes(id, ++revision);
      changes = [
        {
          path,
          operation: "create",
          newByteHash: sha256(bytes),
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
        },
      ];
      contents = { [path]: bytes };
      live.set(path, bytes);
    } else if (roll < 0.35) {
      changes = [{ path, operation: "delete", baseByteHash: sha256(current) }];
      live.delete(path);
      if (!recreate) retired.add(path);
    } else {
      const bytes = claimBytes(id, ++revision);
      changes = [
        {
          path,
          operation: "replace",
          newByteHash: sha256(bytes),
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
          baseByteHash: sha256(current),
        },
      ];
      contents = { [path]: bytes };
      live.set(path, bytes);
    }
    const result = await ledger.commitTransaction({
      transaction: transactionAt(txId, step, id, changes),
      event: eventAt(`ev-${txId}`, step, id),
      contents,
    });
    assert.equal(result.accepted, true, `seed ${seed}: ${result.problems.join("; ")}`);
  }
  return operations;
}

function indexBytes(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[relative(dir, full)] = readFileSync(full, "utf8");
    }
  };
  walk(dir);
  return out;
}

function parts(snapshot: string): { entities: unknown; events: unknown } {
  return JSON.parse(snapshot) as { entities: unknown; events: unknown };
}

describe("derived index rebuild (#21)", () => {
  it("rebuilds a deleted ledger/index byte-identically", async () => {
    const ledger = new FileLedger(root);
    await generateHistory(ledger, 7);
    await ledger.reindex();
    const snapshot = ledger.indexSnapshot();
    const bytes = indexBytes(join(root, "ledger/index"));
    assert.ok(Object.keys(bytes).length > 0, "the index directory holds the watermark");

    rmSync(join(root, "ledger/index"), { recursive: true });
    const fresh = new FileLedger(root);
    await fresh.reindex();

    assert.equal(fresh.indexSnapshot(), snapshot);
    assert.deepEqual(indexBytes(join(root, "ledger/index")), bytes);
  });

  it("rebuilds byte-identically for several seeds, including histories ending in a delete", async () => {
    for (let seed = 100; seed < 110; seed++) {
      rmSync(root, { recursive: true, force: true });
      mkdirSync(join(root, "ledger"), { recursive: true });
      const ledger = new FileLedger(root);
      await generateHistory(ledger, seed);
      await ledger.reindex();
      const snapshot = ledger.indexSnapshot();
      const bytes = indexBytes(join(root, "ledger/index"));
      rmSync(join(root, "ledger/index"), { recursive: true });
      const fresh = new FileLedger(root);
      await fresh.reindex();
      assert.equal(fresh.indexSnapshot(), snapshot, `seed ${seed}`);
      assert.deepEqual(indexBytes(join(root, "ledger/index")), bytes, `seed ${seed}`);
    }
  });
});

describe("reindex idempotence (#26)", () => {
  it("reindexing twice yields the same index, in memory and on disk", async () => {
    const ledger = new FileLedger(root);
    await generateHistory(ledger, 11);
    await ledger.reindex();
    const snapshot = ledger.indexSnapshot();
    const bytes = indexBytes(join(root, "ledger/index"));
    await ledger.reindex();
    assert.equal(ledger.indexSnapshot(), snapshot);
    const fresh = new FileLedger(root);
    await fresh.reindex();
    assert.equal(fresh.indexSnapshot(), snapshot);
    assert.deepEqual(indexBytes(join(root, "ledger/index")), bytes);
  });
});

describe("event-order permutation invariance (#26)", () => {
  const seeds = Array.from({ length: 60 }, (_, i) => i + 1);
  it(`yields the same entities and events for ${seeds.length} seeded permutations of events.jsonl`, async () => {
    for (const seed of seeds) {
      rmSync(root, { recursive: true, force: true });
      mkdirSync(join(root, "ledger"), { recursive: true });
      const ledger = new FileLedger(root);
      await generateHistory(ledger, seed, false);
      await ledger.reindex();
      const expected = parts(ledger.indexSnapshot());

      const lines = ledger.eventLines();
      const permuted = shuffled(lines, mulberry32(seed * 7919));
      writeFileSync(join(root, "ledger/events.jsonl"), `${permuted.join("\n")}\n`);
      const fresh = new FileLedger(root);
      const result = await fresh.reindex();
      const actual = parts(fresh.indexSnapshot());

      assert.deepEqual(
        actual.entities,
        expected.entities,
        `seed ${seed}: entity map differs after permuting events.jsonl (problems: ${result.problems.join("; ")})`,
      );
      assert.deepEqual(actual.events, expected.events, `seed ${seed}: event set differs`);
    }
  });
});

describe("delete/recreate is not recoverable from a permuted log", () => {
  it("never silently picks a different entity map: it matches or reports a conflict", async () => {
    // A recreate carries no hash link to the delete before it, so only the log
    // position orders them. A permuted log must say so, not guess.
    for (let seed = 200; seed < 240; seed++) {
      rmSync(root, { recursive: true, force: true });
      mkdirSync(join(root, "ledger"), { recursive: true });
      const ledger = new FileLedger(root);
      await generateHistory(ledger, seed);
      await ledger.reindex();
      const expected = parts(ledger.indexSnapshot());
      const permuted = shuffled(ledger.eventLines(), mulberry32(seed * 104729));
      writeFileSync(join(root, "ledger/events.jsonl"), `${permuted.join("\n")}\n`);
      const fresh = new FileLedger(root);
      const result = await fresh.reindex();
      const actual = parts(fresh.indexSnapshot());
      if (JSON.stringify(actual.entities) !== JSON.stringify(expected.entities)) {
        assert.ok(
          result.problems.length > 0,
          `seed ${seed}: different entities, no problem reported`,
        );
      }
    }
  });
});
