import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { EntityRef } from "@gentle-science/core";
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

function makeChange(input: {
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

function makeTransaction(input: {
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
    baseRevisions: input.changes.map((change) => ({
      entity: claimRef,
      revision: "C-0001@2",
      canonicalHash: change.newCanonicalHash as string,
      byteHash: change.newByteHash as string,
      canonicalization: CANONICALIZATION_VERSION,
    })),
    changes: [...input.changes],
    canonicalization: CANONICALIZATION_VERSION,
    eventId: input.eventId,
  };
}

function eventFor(id: string, txId: string): Record<string, unknown> {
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
    note: `tx:${txId}`,
  };
}

const CONTENTS = {
  first: fileBytes("first revision"),
  second: fileBytes("second revision"),
  other: fileBytes("another claim", "C-0002"),
};

let root: string;
let ledger: FileLedger;

beforeEach(() => {
  root = join(tmpdir(), `m1-ledger-recovery-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Commit the base state: C-0001 @ first revision. */
async function seedFirstRevision(): Promise<void> {
  const tx = makeTransaction({
    txId: "tx-seed",
    changes: [
      makeChange({ operation: "create", path: "claims/C-0001.json", newBytes: CONTENTS.first }),
    ],
    eventId: "ev-seed",
  });
  const result = await ledger.commitTransaction({
    transaction: tx,
    event: eventFor("ev-seed", "tx-seed"),
    contents: { "claims/C-0001.json": CONTENTS.first },
  });
  assert.equal(result.accepted, true);
}

describe("retained admission validation", () => {
  for (const retry of [false, true]) {
    it(`rejects coordinated staging/prepare tampering through ${retry ? "retry" : "recovery"}`, async () => {
      await seedFirstRevision();
      const path = "claims/C-0002.json";
      const input = {
        transaction: makeTransaction({
          txId: "coordinated",
          eventId: "ev-coordinated",
          changes: [makeChange({ operation: "create", path, newBytes: CONTENTS.other })],
        }),
        event: eventFor("ev-coordinated", "coordinated"),
        contents: { [path]: CONTENTS.other },
      };
      await ledger.commitTransactionUntil(input, "prepare");
      const preparePath = join(root, "ledger/journal/coordinated.prepare.json");
      const stagedPath = join(root, "ledger/staging/coordinated/C-0002.json");
      const prepared = JSON.parse(readFileSync(preparePath, "utf8"));
      const tampered = fileBytes("tampered together", "C-0002");
      prepared.staged[path] = tampered;
      writeFileSync(preparePath, JSON.stringify(prepared));
      writeFileSync(stagedPath, tampered);
      const retained = readFileSync(preparePath, "utf8");
      const watermark = ledger.watermark();
      const lines = ledger.eventLines();
      if (retry) {
        const result = await ledger.commitTransaction({
          ...input,
          contents: { [path]: tampered },
        });
        assert.equal(result.accepted, false);
        assert.match(result.problems.join("\n"), /newByteHash/);
      } else {
        const result = await ledger.recoverInterrupted("coordinated");
        assert.equal(result.action, "conflict-preserved");
        assert.match(result.problems.join("\n"), /newByteHash/);
      }
      assert.equal(existsSync(join(root, path)), false);
      assert.equal(existsSync(join(root, "ledger/journal/coordinated.commit.json")), false);
      // Recovery records the preserved conflict; a refused retry writes nothing.
      const added = ledger.eventLines().slice(lines.length);
      assert.deepEqual(ledger.eventLines().slice(0, lines.length), lines);
      assert.deepEqual(
        added.map((line) => JSON.parse(line).id),
        retry ? [] : ["conflict:coordinated"],
      );
      assert.deepEqual(ledger.watermark(), watermark);
      assert.equal(readFileSync(preparePath, "utf8"), retained);
      assert.equal(readFileSync(stagedPath, "utf8"), tampered);
      assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), CONTENTS.first);
    });
  }
});

describe("crash-window recovery (§11.3)", () => {
  it("completes a transaction interrupted after prepare", async () => {
    const tx = makeTransaction({
      txId: "tx-crash-prepare",
      changes: [
        makeChange({
          operation: "replace",
          path: "claims/C-0001.json",
          newBytes: CONTENTS.second,
          baseByteHash: sha256(CONTENTS.first),
        }),
      ],
      eventId: "ev-r1",
    });
    await seedFirstRevision();
    const stopped = await ledger.commitTransactionUntil(
      {
        transaction: tx,
        event: eventFor("ev-r1", "tx-crash-prepare"),
        contents: { "claims/C-0001.json": CONTENTS.second },
      },
      "prepare",
    );
    assert.equal(stopped.accepted, true);
    // Interrupted: prepare durable, entity not yet replaced, no event.
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), CONTENTS.first);
    assert.ok(!existsSync(join(root, "ledger/journal/tx-crash-prepare.commit.json")));

    const report = await ledger.recoverInterrupted("tx-crash-prepare");
    assert.equal(report.action, "completed");
    assert.deepEqual(report.problems, []);
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), CONTENTS.second);
    assert.equal(ledger.eventLines().length, 2, "exactly one event for the recovered transaction");
    assert.ok(existsSync(join(root, "ledger/journal/tx-crash-prepare.commit.json")));
    // Retrying after recovery is a no-op replay.
    const again = await ledger.recoverInterrupted("tx-crash-prepare");
    assert.equal(again.action, "already-committed");
  });

  it("completes a transaction interrupted after publish without duplicating files", async () => {
    const tx = makeTransaction({
      txId: "tx-crash-publish",
      changes: [
        makeChange({
          operation: "replace",
          path: "claims/C-0001.json",
          newBytes: CONTENTS.second,
          baseByteHash: sha256(CONTENTS.first),
        }),
      ],
      eventId: "ev-r2",
    });
    await seedFirstRevision();
    await ledger.commitTransactionUntil(
      {
        transaction: tx,
        event: eventFor("ev-r2", "tx-crash-publish"),
        contents: { "claims/C-0001.json": CONTENTS.second },
      },
      "publish",
    );
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), CONTENTS.second);
    assert.equal(ledger.eventLines().length, 1, "no event yet after a publish-window crash");

    const report = await ledger.recoverInterrupted("tx-crash-publish");
    assert.equal(report.action, "completed");
    assert.equal(ledger.eventLines().length, 2);
    assert.ok(existsSync(join(root, "ledger/journal/tx-crash-publish.commit.json")));
  });

  it("completes a transaction interrupted after the event line", async () => {
    const tx = makeTransaction({
      txId: "tx-crash-event",
      changes: [
        makeChange({
          operation: "replace",
          path: "claims/C-0001.json",
          newBytes: CONTENTS.second,
          baseByteHash: sha256(CONTENTS.first),
        }),
      ],
      eventId: "ev-r3",
    });
    await seedFirstRevision();
    await ledger.commitTransactionUntil(
      {
        transaction: tx,
        event: eventFor("ev-r3", "tx-crash-event"),
        contents: { "claims/C-0001.json": CONTENTS.second },
      },
      "event",
    );
    assert.equal(ledger.eventLines().length, 2, "event line is durable before the commit record");
    assert.ok(!existsSync(join(root, "ledger/journal/tx-crash-event.commit.json")));

    const report = await ledger.recoverInterrupted("tx-crash-event");
    assert.equal(report.action, "completed");
    assert.equal(ledger.eventLines().length, 2, "recovery must not append a second event");
    assert.ok(existsSync(join(root, "ledger/journal/tx-crash-event.commit.json")));
  });

  it("refuses recovery when retained staging diverges from the prepared manifest", async () => {
    const tx = makeTransaction({
      txId: "tx-crash-tamper",
      changes: [
        makeChange({ operation: "create", path: "claims/C-0002.json", newBytes: CONTENTS.other }),
      ],
      eventId: "ev-r4",
    });
    await ledger.commitTransactionUntil(
      {
        transaction: tx,
        event: eventFor("ev-r4", "tx-crash-tamper"),
        contents: { "claims/C-0002.json": CONTENTS.other },
      },
      "prepare",
    );
    // Tamper with the retained staging bytes.
    const staging = join(root, "ledger/staging/tx-crash-tamper/C-0002.json");
    writeFileSync(staging, fileBytes("tampered", "C-0002"));

    const report = await ledger.recoverInterrupted("tx-crash-tamper");
    assert.equal(report.action, "conflict-preserved");
    assert.ok(
      !existsSync(join(root, "claims/C-0002.json")),
      "a conflicting recovery must not admit content",
    );
    // Only the conflict record, never the transaction's own event.
    assert.deepEqual(
      ledger.eventLines().map((line) => JSON.parse(line).id),
      ["conflict:tx-crash-tamper"],
    );
  });

  it("emits one conflict event when recovery preserves an external edit, and only once", async () => {
    await seedFirstRevision();
    const tx = makeTransaction({
      txId: "tx-external",
      changes: [
        makeChange({
          operation: "replace",
          path: "claims/C-0001.json",
          newBytes: CONTENTS.second,
          baseByteHash: sha256(CONTENTS.first),
        }),
      ],
      eventId: "ev-external",
    });
    await ledger.commitTransactionUntil(
      {
        transaction: tx,
        event: eventFor("ev-external", "tx-external"),
        contents: { "claims/C-0001.json": CONTENTS.second },
      },
      "prepare",
    );
    const external = fileBytes("edited outside the ledger while the transaction was pending");
    writeFileSync(join(root, "claims/C-0001.json"), external);

    const report = await ledger.recoverInterrupted("tx-external");
    assert.equal(report.action, "conflict-preserved");
    // Both versions survive: the external bytes live, the pending bytes in staging.
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), external);
    assert.equal(
      readFileSync(join(root, "ledger/staging/tx-external/C-0001.json"), "utf8"),
      CONTENTS.second,
    );
    const conflicts = ledger
      .eventLines()
      .map((line) => JSON.parse(line))
      .filter((event) => event.type === "conflict");
    assert.equal(conflicts.length, 1);
    const [conflict] = conflicts;
    assert.equal(conflict.id, "conflict:tx-external");
    assert.equal(conflict.outcome, "blocked");
    assert.deepEqual(conflict.used, [claimRef]);
    assert.deepEqual(conflict.generated, []);
    assert.match(conflict.note, /tx-external/);
    assert.match(conflict.note, /diverge from the declared base/);
    assert.equal(
      ledger.eventLines().some((line) => JSON.parse(line).id === "ev-external"),
      false,
      "the conflicting transaction's own event is not admitted",
    );

    const again = await ledger.recoverInterrupted("tx-external");
    assert.equal(again.action, "conflict-preserved");
    assert.equal(
      ledger.eventLines().filter((line) => JSON.parse(line).type === "conflict").length,
      1,
      "a repeated recovery does not record the same conflict twice",
    );
    // The conflict record is history, not drift: check still reports only the pending staging.
    const { drift } = await ledger.check();
    assert.deepEqual(drift.map((finding) => finding.kind).sort(), [
      "content-hash-mismatch",
      "unadmitted-staging",
    ]);
  });

  it("treats orphan staging without a prepare record as unadmitted diagnostics", async () => {
    mkdirSync(join(root, "ledger/staging/tx-orphan"), { recursive: true });
    writeFileSync(join(root, "ledger/staging/tx-orphan/C-0002.json"), CONTENTS.other);
    const report = await ledger.recoverInterrupted("tx-orphan");
    assert.equal(report.action, "not-admitted");
    assert.ok(!existsSync(join(root, "claims/C-0002.json")));
    const drift = await ledger.check();
    assert.ok(
      drift.drift.some((d) => d.kind === "unadmitted-staging" && d.path.includes("tx-orphan")),
      "orphan staging must surface as a finding",
    );
  });
});

describe("drift detection (research check)", () => {
  it("reports no drift on a healthy ledger", async () => {
    await seedFirstRevision();
    const drift = await ledger.check();
    assert.deepEqual(drift.drift, []);
    assert.deepEqual(drift.conflicts, []);
  });

  it("detects a manual edit as content-hash-mismatch, preserving both versions", async () => {
    await seedFirstRevision();
    const edited = fileBytes("edited by a human, then imported explicitly");
    writeFileSync(join(root, "claims/C-0001.json"), edited);
    const drift = await ledger.check();
    const mismatch = drift.drift.find((d) => d.kind === "content-hash-mismatch");
    assert.ok(mismatch, "manual edit must be reported");
    assert.equal(mismatch?.path, "claims/C-0001.json");
    // Both versions survive: the edited bytes in place, the admitted revision retained.
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), edited);
    assert.ok(existsSync(join(root, "ledger/revisions")), "admitted revision bytes stay retained");
    // The manual edit can then be admitted explicitly as a new revision.
    const tx = makeTransaction({
      txId: "tx-import",
      changes: [
        makeChange({
          operation: "replace",
          path: "claims/C-0001.json",
          newBytes: edited,
          baseByteHash: sha256Hex(edited),
        }),
      ],
      eventId: "ev-import",
    });
    const result = await ledger.commitTransaction({
      transaction: tx,
      event: eventFor("ev-import", "tx-import"),
      contents: { "claims/C-0001.json": edited },
    });
    assert.equal(result.accepted, true);
    const after = await ledger.check();
    assert.deepEqual(after.drift, []);
  });

  it("detects a committed entity file that disappeared as missing-file", async () => {
    await seedFirstRevision();
    rmSync(join(root, "claims/C-0001.json"));
    const drift = await ledger.check();
    assert.ok(
      drift.drift.some((d) => d.kind === "missing-file" && d.path === "claims/C-0001.json"),
    );
  });

  it("restores exact missing bytes from a transaction snapshot", async () => {
    const prior = fileBytes("snapshot me");
    mkdirSync(join(root, "claims"), { recursive: true });
    writeFileSync(join(root, "claims/C-0001.json"), prior);
    const tx = makeTransaction({
      txId: "tx-snap-restore",
      changes: [
        makeChange({
          operation: "replace",
          path: "claims/C-0001.json",
          newBytes: CONTENTS.second,
          baseByteHash: sha256(prior),
        }),
      ],
      eventId: "ev-snap",
    });
    await ledger.commitTransaction({
      transaction: tx,
      event: eventFor("ev-snap", "tx-snap-restore"),
      contents: { "claims/C-0001.json": CONTENTS.second },
    });
    rmSync(join(root, "claims/C-0001.json"));
    const restored = ledger.restoreFromSnapshot("tx-snap-restore", "claims/C-0001.json");
    assert.ok(restored.restored);
    assert.equal(readFileSync(join(root, "claims/C-0001.json"), "utf8"), prior);
  });

  it("detects a duplicate event id with different payloads as a conflict", async () => {
    await seedFirstRevision();
    const lines = ledger.eventLines();
    writeFileSync(
      join(root, "ledger/events.jsonl"),
      `${lines.join("\n")}\n${JSON.stringify({ ...JSON.parse(lines[0] as string), note: "forged" })}\n`,
      "utf8",
    );
    const drift = await ledger.check();
    assert.equal(drift.drift.filter((d) => d.kind === "event-id-conflict").length, 1);
    assert.ok(drift.conflicts.length >= 1, "a conflicting event id is surfaced as a conflict");
    // Both payloads preserved; nothing was resolved silently.
    assert.equal(ledger.eventLines().length, 2);
  });

  it("isolates a truncated journal tail and preserves the damaged bytes", async () => {
    await seedFirstRevision();
    const valid = ledger.eventLines();
    writeFileSync(
      join(root, "ledger/events.jsonl"),
      `${valid.join("\n")}\n{"id":"ev-trunc","partial`,
      "utf8",
    );
    const before = await ledger.check();
    assert.equal(before.drift.filter((d) => d.kind === "truncated-journal-line").length, 1);

    const repaired = ledger.repairTruncatedTail();
    assert.equal(repaired.quarantinedLines, 1);
    assert.ok(repaired.quarantinePath.length > 0);
    assert.ok(readFileSync(repaired.quarantinePath, "utf8").includes("ev-trunc"));
    assert.equal(ledger.eventLines().length, valid.length, "the valid segment is untouched");
    const after = await ledger.check();
    assert.deepEqual(after.drift, []);
  });

  it("detects an entity file with no recorded transaction as entity-without-event", async () => {
    await seedFirstRevision();
    mkdirSync(join(root, "claims"), { recursive: true });
    writeFileSync(join(root, "claims/C-0099.json"), fileBytes("phantom", "C-0099"));
    const drift = await ledger.check();
    assert.ok(
      drift.drift.some((d) => d.kind === "entity-without-event" && d.path === "claims/C-0099.json"),
    );
  });
});
