import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs, {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { EntityRef } from "@kinquiria/core";
import { FileLedger, sha256Hex } from "./engine.js";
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

function claimContent(text: string, canonicalHash?: string): Record<string, unknown> {
  const content: Record<string, unknown> = {
    schemaVersion: 1,
    kind: "claim",
    id: "C-0001",
    text,
    questionIds: ["Q-0001"],
  };
  if (canonicalHash !== undefined) content.canonicalHash = canonicalHash;
  return content;
}

function fileBytes(text: string): string {
  const content = claimContent(text);
  content.canonicalHash = revisionHash(content);
  return `${JSON.stringify(content, null, 2)}\n`;
}

function makeTransaction(input: {
  txId: string;
  operation: "create" | "replace";
  path: string;
  newBytes: string;
  baseByteHash?: string;
}): { transaction: TransactionRecord; contents: Record<string, string> } {
  const change: FileChange = {
    path: input.path,
    operation: input.operation,
    newByteHash: sha256(input.newBytes),
    newCanonicalHash: revisionHash(JSON.parse(input.newBytes)),
    ...(input.baseByteHash !== undefined ? { baseByteHash: input.baseByteHash } : {}),
  };
  const record: TransactionRecord = {
    schemaVersion: 1,
    transactionId: input.txId,
    phase: TRANSACTION_PHASE.commit,
    ts: "2026-10-17T12:00:00Z",
    author: { id: "agent-1", session: "ses-77" },
    baseRevisions: [
      {
        entity: claimRef,
        revision: input.operation === "replace" ? "C-0001@1" : "C-0001@2",
        canonicalHash: revisionHash(JSON.parse(input.newBytes)),
        byteHash: sha256(input.newBytes),
        canonicalization: CANONICALIZATION_VERSION,
      },
    ],
    changes: [change],
    canonicalization: CANONICALIZATION_VERSION,
    eventId: "ev-0001",
  };
  return { transaction: record, contents: { [input.path]: input.newBytes } };
}

function eventFor(txId: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: "ev-0001",
    ts: "2026-10-17T12:00:01Z",
    type: "derivation",
    activity: { kind: "synthesis", instrument: "test.harness@0.1.0", capabilityVersion: "0.1.0" },
    used: [],
    generated: [{ kind: "claim", id: "C-0001" }],
    agent: { id: "agent-1" },
    outcome: "success",
    note: `tx:${txId}`,
  };
}

let root: string;
let ledger: FileLedger;

beforeEach(() => {
  mkdirSync("tmp", { recursive: true });
  root = mkdtempSync("tmp/m1-ledger-test-");
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("FileLedger commitTransaction (§11.3 protocol)", () => {
  it("admits a valid create transaction end to end", async () => {
    const bytes = fileBytes("The element has three nodes.");
    const { transaction, contents } = makeTransaction({
      txId: "tx-0001",
      operation: "create",
      path: "claims/C-0001.json",
      newBytes: bytes,
    });
    const result = await ledger.commitTransaction({
      transaction,
      event: eventFor("tx-0001"),
      contents,
    });
    assert.deepEqual(result.problems, []);
    assert.equal(result.accepted, true);

    // Entity file holds the exact staged bytes.
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), bytes);

    // Exactly one event line, and it parses back as a valid event.
    const lines = readFileSync(join(root, "ledger/events.jsonl"), "utf8").trim().split("\n");
    assert.equal(lines.length, 1);

    // Journal holds the durable phase records.
    assert.ok(existsSync(join(root, "ledger/journal/tx-0001.prepare.json")));
    assert.ok(existsSync(join(root, "ledger/journal/tx-0001.commit.json")));

    // The admitted revision's exact bytes are retained by hash.
    const revisionPath = join(
      root,
      "ledger/revisions",
      sha256(bytes).slice("sha256:".length, "sha256:".length + 2),
      `${sha256(bytes).slice("sha256:".length)}.json`,
    );
    assert.ok(existsSync(revisionPath), `expected retained revision at ${revisionPath}`);
  });

  it("rejects an invalid event envelope without touching the tree", async () => {
    const bytes = fileBytes("x");
    const { transaction, contents } = makeTransaction({
      txId: "tx-bad",
      operation: "create",
      path: "claims/C-0001.json",
      newBytes: bytes,
    });
    const bad = { ...eventFor("tx-bad"), id: "" };
    const result = await ledger.commitTransaction({ transaction, event: bad, contents });
    assert.equal(result.accepted, false);
    assert.ok(result.problems.length >= 1);
    assert.ok(!existsSync(join(root, "claims/C-0001.json")));
    assert.ok(!existsSync(join(root, "ledger/events.jsonl")));
  });

  it("rejects a transaction whose staged bytes do not match the declared hashes", async () => {
    const bytes = fileBytes("declared");
    const { transaction, contents } = makeTransaction({
      txId: "tx-diverge",
      operation: "create",
      path: "claims/C-0001.json",
      newBytes: bytes,
    });
    const tampered = { ...contents, "claims/C-0001.json": fileBytes("tampered") };
    const result = await ledger.commitTransaction({
      transaction,
      event: eventFor("tx-diverge"),
      contents: tampered,
    });
    assert.equal(result.accepted, false);
    assert.ok(!existsSync(join(root, "claims/C-0001.json")));
  });

  it("rejects a replace whose live bytes diverge from the declared base", async () => {
    const prior = fileBytes("prior");
    mkdirSync(join(root, "claims"), { recursive: true });
    writeFileSync(join(root, "claims/C-0001.json"), prior);
    const next = fileBytes("next");
    const { transaction, contents } = makeTransaction({
      txId: "tx-conflict",
      operation: "replace",
      path: "claims/C-0001.json",
      newBytes: next,
      baseByteHash: sha256("different-prior-bytes"),
    });
    const result = await ledger.commitTransaction({
      transaction,
      event: eventFor("tx-conflict"),
      contents,
    });
    assert.equal(result.accepted, false);
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), prior);
    assert.ok(!existsSync(join(root, "ledger/events.jsonl")));
  });

  it("rejects a replace of a file that does not exist", async () => {
    const next = fileBytes("next");
    const { transaction, contents } = makeTransaction({
      txId: "tx-missing",
      operation: "replace",
      path: "claims/C-0001.json",
      newBytes: next,
      baseByteHash: sha256("anything"),
    });
    const result = await ledger.commitTransaction({
      transaction,
      event: eventFor("tx-missing"),
      contents,
    });
    assert.equal(result.accepted, false);
    assert.ok(!existsSync(join(root, "claims/C-0001.json")));
  });

  it("retries the same transaction idempotently", async () => {
    const bytes = fileBytes("idempotent");
    const { transaction, contents } = makeTransaction({
      txId: "tx-retry",
      operation: "create",
      path: "claims/C-0001.json",
      newBytes: bytes,
    });
    const first = await ledger.commitTransaction({
      transaction,
      event: eventFor("tx-retry"),
      contents,
    });
    const second = await ledger.commitTransaction({
      transaction,
      event: eventFor("tx-retry"),
      contents,
    });
    assert.equal(first.accepted, true);
    assert.equal(second.accepted, true);
    const lines = readFileSync(join(root, "ledger/events.jsonl"), "utf8").trim().split("\n");
    assert.equal(lines.length, 1, "a retried transaction must not append a second event");
  });

  it("rejects a replay of the same transaction id with different payload", async () => {
    const bytes = fileBytes("original");
    const { transaction, contents } = makeTransaction({
      txId: "tx-reuse",
      operation: "create",
      path: "claims/C-0001.json",
      newBytes: bytes,
    });
    await ledger.commitTransaction({ transaction, event: eventFor("tx-reuse"), contents });
    const other = makeTransaction({
      txId: "tx-reuse",
      operation: "create",
      path: "claims/C-0002.json",
      newBytes: fileBytes("different"),
    }).transaction;
    const result = await ledger.commitTransaction({
      transaction: other,
      event: { ...eventFor("tx-reuse"), id: "ev-0002" },
      contents: { "claims/C-0002.json": fileBytes("different") },
    });
    assert.equal(result.accepted, false);
    const lines = readFileSync(join(root, "ledger/events.jsonl"), "utf8").trim().split("\n");
    assert.equal(lines.length, 1);
  });

  it("retains the prior bytes in a snapshot on replace", async () => {
    const prior = fileBytes("prior");
    mkdirSync(join(root, "claims"), { recursive: true });
    writeFileSync(join(root, "claims/C-0001.json"), prior);
    const next = fileBytes("next");
    const { transaction, contents } = makeTransaction({
      txId: "tx-snap",
      operation: "replace",
      path: "claims/C-0001.json",
      newBytes: next,
      baseByteHash: sha256(prior),
    });
    const result = await ledger.commitTransaction({
      transaction,
      event: eventFor("tx-snap"),
      contents,
    });
    assert.equal(result.accepted, true);
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), next);
    const snapshots = ledger.listSnapshots("tx-snap");
    assert.equal(snapshots.length, 1);
    assert.equal(readFileSync(snapshots[0] as string, "utf8"), prior);
  });

  it("advances the watermark only on commit", async () => {
    const bytes = fileBytes("watermarked");
    const { transaction, contents } = makeTransaction({
      txId: "tx-wm",
      operation: "create",
      path: "claims/C-0001.json",
      newBytes: bytes,
    });
    const before = ledger.watermark();
    await ledger.commitTransaction({ transaction, event: eventFor("tx-wm"), contents });
    const after = ledger.watermark();
    assert.equal(before.committedTransactions, 0);
    assert.equal(after.committedTransactions, 1);
    assert.equal(after.lastTransactionId, "tx-wm");
  });

  it("appends an event-only transaction without entity files", async () => {
    const result = await ledger.append(eventFor("ev-only"));
    assert.equal(result.accepted, true);
    const lines = readFileSync(join(root, "ledger/events.jsonl"), "utf8").trim().split("\n");
    assert.equal(lines.length, 1);
    assert.ok(!existsSync(join(root, "claims")));
  });

  it("rejects a duplicate event id with different payload", async () => {
    await ledger.append(eventFor("ev-dup"));
    const conflicting = { ...eventFor("ev-dup"), note: "different" };
    const result = await ledger.append(conflicting);
    assert.equal(result.accepted, false);
    const lines = readFileSync(join(root, "ledger/events.jsonl"), "utf8").trim().split("\n");
    assert.equal(lines.length, 1);
  });

  it("replays a duplicate event with identical payload idempotently", async () => {
    const event = eventFor("ev-same");
    const first = await ledger.append(event);
    const second = await ledger.append(event);
    assert.equal(first.accepted, true);
    assert.equal(second.accepted, true);
    const lines = readFileSync(join(root, "ledger/events.jsonl"), "utf8").trim().split("\n");
    assert.equal(lines.length, 1);
  });
});

it("check preserves valid ledger and recovery while excluding intentional drafts only", async () => {
  const input = makeTransaction({
    txId: "tx-draft-scan",
    operation: "create",
    path: "claims/C-0001.json",
    newBytes: fileBytes("admitted"),
  });
  await ledger.commitTransactionUntil({ ...input, event: eventFor("tx-draft-scan") }, "prepare");
  assert.ok((await ledger.check()).drift.some((d) => d.kind === "unadmitted-staging"));
  assert.equal((await ledger.recoverInterrupted("tx-draft-scan")).action, "completed");
  assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
  mkdirSync(join(root, "claims/draft"), { recursive: true });
  writeFileSync(
    join(root, "claims/draft/C-draft.json"),
    JSON.stringify({
      draftVersion: 1,
      claim: { id: "C-draft", text: "candidate", questionIds: [] },
      evidence: {
        id: "E-draft",
        claimId: "C-draft",
        target: { kind: "source", id: "S-1" },
        locator: {},
      },
    }),
  );
  writeFileSync(join(root, "claims/C-unrecorded.json"), "{}");
  writeFileSync(join(root, "claims/draft/foreign.json"), "{}");
  assert.deepEqual((await ledger.check()).drift.map((d) => d.path).sort(), [
    "claims/C-unrecorded.json",
    "claims/draft/foreign.json",
  ]);
});

describe("event-only reconciliation", () => {
  it("recognizes healthy append records and legacy unprepared events", async () => {
    const payload = eventFor("healthy");
    assert.equal((await ledger.append(payload)).accepted, true);
    const legacy = { ...payload, id: "legacy" };
    writeFileSync(
      join(root, "ledger/events.jsonl"),
      `${ledger.eventLines().join("\n")}\n${JSON.stringify(legacy)}\n`,
    );
    assert.deepEqual(await ledger.reindex(), { entities: 0, events: 2, problems: [] });
    assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
    assert.deepEqual(await ledger.append(legacy), {
      accepted: true,
      problems: [],
      transactionId: "event:legacy",
    });
    assert.equal(ledger.eventLines().length, 2);
  });

  // Windows lets no name have a colon: no other test of these files runs on what a ledger of before kept.
  it("reads the records of before, which were named with the id as it is", {
    skip: process.platform === "win32",
  }, async () => {
    const payload = eventFor("named");
    assert.equal((await ledger.append(payload)).accepted, true);
    const journal = join(root, "ledger/journal");
    const names = readdirSync(journal);
    assert.deepEqual(names.sort(), ["event%3Aev-0001.commit.json", "event%3Aev-0001.prepare.json"]);
    for (const name of names)
      renameSync(join(journal, name), join(journal, name.replace("%3A", ":")));
    assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
    assert.equal((await ledger.append(payload)).accepted, true);
    assert.equal((await ledger.recoverInterrupted("event:ev-0001")).action, "already-committed");
    assert.equal(readdirSync(journal).length, 2);
  });

  for (const window of ["before-event", "before-commit"] as const) {
    it(`reconciles identical append retry ${window} and rejects conflicting retry unchanged`, async () => {
      const payload = eventFor(window);
      const original = fs.openSync;
      fs.openSync = ((path, ...args) => {
        const target = String(path);
        if (
          target.endsWith(
            window === "before-event"
              ? join("ledger", "events.jsonl")
              : "event%3Aev-0001.commit.json",
          )
        ) {
          throw new Error(`injected ${window}`);
        }
        return original(path, ...args);
      }) as typeof fs.openSync;
      syncBuiltinESMExports();
      try {
        await assert.rejects(ledger.append(payload), new RegExp(`injected ${window}`));
      } finally {
        fs.openSync = original;
        syncBuiltinESMExports();
      }
      const prepare = join(root, "ledger/journal/event%3Aev-0001.prepare.json");
      const before = {
        lines: ledger.eventLines(),
        watermark: ledger.watermark(),
        prepare: readFileSync(prepare, "utf8"),
      };
      // Before the event exists, the legacy intent carries only its ID: there
      // is no retained payload with which to prove a conflicting retry.
      if (window === "before-commit") {
        assert.equal((await ledger.append({ ...payload, note: "different" })).accepted, false);
        assert.deepEqual(ledger.eventLines(), before.lines);
        assert.deepEqual(ledger.watermark(), before.watermark);
        assert.equal(readFileSync(prepare, "utf8"), before.prepare);
        assert.equal(existsSync(join(root, "ledger/journal/event%3Aev-0001.commit.json")), false);
        assert.equal((await ledger.reindex()).events, 0);
      }
      assert.equal((await ledger.append(payload)).accepted, true);
      assert.equal(ledger.eventLines().length, 1);
      assert.equal((await ledger.recoverInterrupted("event:ev-0001")).action, "already-committed");
      assert.deepEqual(await ledger.reindex(), { entities: 0, events: 1, problems: [] });
      assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
      const watermark = ledger.watermark();
      assert.equal((await ledger.append(payload)).accepted, true);
      assert.deepEqual(ledger.watermark(), watermark);
    });
  }
});

describe("sha256Hex helper", () => {
  it("matches the node:crypto digest", () => {
    assert.equal(sha256Hex("abc"), sha256("abc"));
  });
});
