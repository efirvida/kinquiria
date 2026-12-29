import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { EntityRef } from "@kinquiria/core";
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

async function admit(txId: string, bytes: string, prior?: string, path = "claims/C-0001.json") {
  const input = {
    transaction: tx({
      txId,
      eventId: `ev-${txId}`,
      changes: [
        change({
          operation: prior === undefined ? "create" : "replace",
          path,
          newBytes: bytes,
          ...(prior === undefined ? {} : { baseByteHash: sha256(prior) }),
        }),
      ],
    }),
    event: event(`ev-${txId}`),
    contents: { [path]: bytes },
  };
  assert.deepEqual(await ledger.commitTransaction(input), {
    accepted: true,
    problems: [],
    transactionId: txId,
  });
  return input;
}

describe("reconciled reconstruction regressions", () => {
  for (const corruption of ["missing", "single", "duplicate"] as const) {
    it(`blocks ${corruption} completion without losing unaffected state`, async () => {
      const bytes = fileBytes("affected");
      await admit("affected", bytes);
      await admit("control", fileBytes("control", "C-0002"), undefined, "claims/C-0002.json");
      const lines = ledger.eventLines();
      const forged = JSON.stringify({ ...JSON.parse(lines[0] as string), note: "forged" });
      const retained =
        corruption === "missing"
          ? [lines[1]]
          : corruption === "single"
            ? [forged, lines[1]]
            : [...lines, forged];
      writeFileSync(join(root, "ledger/events.jsonl"), `${retained.join("\n")}\n`);
      const before = ledger.eventLines();
      const result = await ledger.reindex();
      assert.equal(result.entities, 1);
      assert.equal(result.events, 1);
      assert.ok(result.problems.length > 0);
      assert.equal(ledger.indexedEntity("claims/C-0001.json"), undefined);
      assert.ok(ledger.indexedEntity("claims/C-0002.json"));
      assert.deepEqual(ledger.eventLines(), before);
      assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), bytes);
      assert.ok(existsSync(join(root, "ledger/journal/affected.prepare.json")));
      assert.equal(ledger.watermark().committedTransactions, 1);
      assert.equal(ledger.watermark().eventCount, 1);
    });
  }

  for (const reverse of [false, true]) {
    it(`reconstructs generated chains with ${reverse ? "reversed" : "tied"} mtimes and cold index`, async () => {
      let previous: string | undefined;
      const inputs = [];
      for (let n = 0; n < 5; n += 1) {
        const bytes = fileBytes(`generated revision ${n}`);
        const id = `tx-${5 - n}`;
        inputs.push(await admit(id, bytes, previous));
        utimesSync(join(root, `ledger/journal/${id}.prepare.json`), 100, reverse ? 105 - n : 100);
        previous = bytes;
      }
      // Event permutations preserve each chain's dependency order. Interleave
      // independent operations in both directions, without moving a successor
      // before its predecessor.
      await admit(
        "independent",
        fileBytes("independent", "C-0002"),
        undefined,
        "claims/C-0002.json",
      );
      const original = ledger.eventLines();
      for (const lines of [original, [original[5], ...original.slice(0, 5)]]) {
        writeFileSync(join(root, "ledger/events.jsonl"), `${lines.join("\n")}\n`);
        renameSync(
          join(root, "ledger/index"),
          join(root, `saved-index-${lines === original ? 0 : 1}`),
        );
        ledger = new FileLedger(root);
        assert.deepEqual(await ledger.reindex(), { entities: 2, events: 6, problems: [] });
        assert.equal(
          ledger.indexedEntity("claims/C-0001.json")?.byteHash,
          sha256(previous as string),
        );
        assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
        assert.equal(ledger.watermark().committedTransactions, 6);
      }
      const replay = inputs[4];
      assert.ok(replay);
      const before = ledger.watermark();
      assert.equal((await ledger.commitTransaction(replay)).accepted, true);
      assert.deepEqual(ledger.watermark(), before);
    });
  }

  it("preserves a serialized delete/recreate lifecycle and matching completion replay", async () => {
    const bytes = fileBytes("reusable bytes");
    const first = await admit("create", bytes);
    const deletion = {
      transaction: {
        ...first.transaction,
        transactionId: "delete",
        eventId: "ev-delete",
        changes: [
          {
            path: "claims/C-0001.json",
            operation: "delete" as const,
            baseByteHash: sha256(bytes),
          },
        ],
      },
      event: event("ev-delete"),
      contents: {},
    };
    assert.equal((await ledger.commitTransaction(deletion)).accepted, true);
    assert.equal(existsSync(join(root, "claims/C-0001.json")), false);
    await admit("recreate", bytes);
    const lines = ledger.eventLines();
    writeFileSync(join(root, "ledger/events.jsonl"), `${lines.join("\n")}\n${lines[2]}\n`);
    assert.deepEqual(await ledger.reindex(), { entities: 1, events: 3, problems: [] });
    assert.equal(ledger.indexedEntity("claims/C-0001.json")?.lastTransactionId, "recreate");
    assert.equal(ledger.watermark().committedTransactions, 3);
    assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
  });

  it("preserves an external-base replacement followed by a return to original bytes", async () => {
    const original = fileBytes("external original");
    const edited = fileBytes("edited");
    mkdirSync(join(root, "claims"), { recursive: true });
    writeFileSync(join(root, "claims/C-0001.json"), original);
    await admit("external-edit", edited, original);
    assert.deepEqual(await ledger.reindex(), { entities: 1, events: 1, problems: [] });
    assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
    await admit("return-original", original, edited);
    const lines = ledger.eventLines();
    const snapshots = ledger.listSnapshots("external-edit");
    assert.equal(snapshots.length, 1);
    assert.equal(readFileSync(snapshots[0] as string, "utf8"), original);
    assert.deepEqual(await ledger.reindex(), { entities: 1, events: 2, problems: [] });
    assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
    assert.equal(ledger.indexedEntity("claims/C-0001.json")?.byteHash, sha256(original));
    assert.equal(ledger.indexedEntity("claims/C-0001.json")?.lastTransactionId, "return-original");
    assert.equal(ledger.watermark().committedTransactions, 2);
    assert.equal(ledger.watermark().eventCount, 2);
    assert.deepEqual(ledger.eventLines(), lines);
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), original);
    assert.equal(readFileSync(snapshots[0] as string, "utf8"), original);
  });

  it("preserves repeated delete/recreate occurrences without optional delete bases", async () => {
    const bytes = fileBytes("reused after each deletion");
    const first = await admit("create-0", bytes);
    const ids = ["create-0"];
    for (let n = 1; n <= 2; n += 1) {
      const id = `delete-${n}`;
      assert.deepEqual(
        await ledger.commitTransaction({
          transaction: {
            ...first.transaction,
            transactionId: id,
            eventId: `ev-${id}`,
            baseRevisions: [],
            changes: [{ path: "claims/C-0001.json", operation: "delete" }],
          },
          event: event(`ev-${id}`),
          contents: {},
        }),
        { accepted: true, problems: [], transactionId: id },
      );
      assert.equal(existsSync(join(root, "claims/C-0001.json")), false);
      ids.push(id);
      await admit(`create-${n}`, bytes);
      ids.push(`create-${n}`);
    }
    for (const [n, id] of ids.entries()) {
      utimesSync(join(root, `ledger/journal/${id}.prepare.json`), 100 + n, 100 + n);
    }
    const lines = ledger.eventLines();
    assert.deepEqual(await ledger.reindex(), { entities: 1, events: 5, problems: [] });
    assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
    assert.equal(ledger.indexedEntity("claims/C-0001.json")?.lastTransactionId, "create-2");
    assert.equal(ledger.indexedEntity("claims/C-0001.json")?.byteHash, sha256(bytes));
    assert.equal(ledger.watermark().committedTransactions, 5);
    assert.equal(ledger.watermark().eventCount, 5);
    assert.deepEqual(ledger.eventLines(), lines);
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), bytes);
    for (const id of ["delete-1", "delete-2"]) {
      const snapshots = ledger.listSnapshots(id);
      assert.equal(snapshots.length, 1);
      assert.equal(readFileSync(snapshots[0] as string, "utf8"), bytes);
    }
  });

  it("preserves incompatible branches without accepting either successor", async () => {
    const base = fileBytes("base");
    await admit("base", base);
    await admit("left", fileBytes("left"), base);
    // Simulate a second serialized branch imported from another working copy.
    writeFileSync(join(root, "claims/C-0001.json"), base);
    await admit("right", fileBytes("right"), base);
    const before = ledger.eventLines();
    const result = await ledger.reindex();
    assert.ok(result.problems.some((p) => /branch|conflict/.test(p)));
    assert.equal(ledger.indexedEntity("claims/C-0001.json")?.byteHash, sha256(base));
    assert.deepEqual(ledger.eventLines(), before);
    assert.equal(ledger.watermark().committedTransactions, 1);
    assert.ok((await ledger.check()).conflicts.length > 0);
  });
});

describe("Ledger contract surface", () => {
  it("exposes the entity kinds and outcomes it recognises", async () => {
    assert.ok(ledger.entityKinds.length >= 12);
    assert.deepEqual([...ledger.outcomes].sort(), ["fail", "inconclusive", "not_run", "pass"]);
  });
});

describe("reindex (rebuildable, idempotent, never authoritative)", () => {
  it("in a read-only ledger indexes in memory and writes nothing, with the index folder missing or the hint stale", async () => {
    await admit("tx-1", fileBytes("first"));
    const files = (): string[] => {
      const out: string[] = [];
      const walk = (at: string, rel: string) => {
        for (const entry of readdirSync(at, { withFileTypes: true })) {
          const path = `${rel}/${entry.name}`;
          if (entry.isDirectory()) {
            out.push(`${path}/`);
            walk(join(at, entry.name), path);
          } else out.push(`${path} ${sha256(readFileSync(join(at, entry.name), "utf8"))}`);
        }
      };
      walk(root, "");
      return out.sort();
    };
    rmSync(join(root, "ledger/index"), { recursive: true, force: true });
    rmSync(join(root, "ledger/revisions"), { recursive: true, force: true });
    // As in a clone: git keeps no empty folder.
    rmSync(join(root, "ledger/staging"), { recursive: true, force: true });
    rmSync(join(root, "ledger/snapshots"), { recursive: true, force: true });
    const before = files();
    const reader = new FileLedger(root, { readOnly: true });
    const done = await reader.reindex();
    assert.equal(done.entities, 1);
    assert.equal(reader.indexedEntities()[0]?.id, "C-0001");
    assert.deepEqual(files(), before);
    // A hint behind the history is left as it is, too.
    mkdirSync(join(root, "ledger/index"));
    writeFileSync(
      join(root, "ledger/index/watermark.json"),
      '{"committedTransactions":0,"eventCount":0,"updatedAt":""}\n',
    );
    const stale = files();
    await new FileLedger(root, { readOnly: true }).reindex();
    assert.deepEqual(files(), stale);
    // The writing ledger of the same folder does bring it up to date.
    await new FileLedger(root).reindex();
    assert.notDeepEqual(files(), stale);
  });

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
