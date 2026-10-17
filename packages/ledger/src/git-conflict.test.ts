import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FileLedger, sha256Hex } from "./engine.js";
import { revisionHash, type TransactionRecord } from "./transactions.js";

/**
 * §11.3 Git-conflict scenario, exercised on real temporary repositories:
 * both histories and their parents are preserved; reused event ids, missing
 * commits and journal modifications are detected; reconciliation happens by
 * a NEW event under a human decision, never last-writer-wins.
 */

let root: string;
let ledger: FileLedger;

function git(args: readonly string[], opts: { allowFailure?: boolean } = {}): string {
  try {
    return execFileSync("git", ["-c", "user.email=t@example.org", "-c", "user.name=T", ...args], {
      cwd: root,
      encoding: "utf8",
    });
  } catch (error) {
    if (opts.allowFailure) return String((error as { stderr?: Buffer }).stderr ?? "failed");
    throw error;
  }
}

function event(id: string, note: string): Record<string, unknown> {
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
    note,
  };
}

beforeEach(() => {
  root = join(tmpdir(), `m1-git-conflict-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(root, { recursive: true });
  execFileSync("git", ["init", "-b", "main", "-q"], { cwd: root });
  ledger = new FileLedger(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("Git conflict between branches (§11.3)", () => {
  it("preserves both histories, detects reused ids, and resolves by a new event", async () => {
    // Seed state, committed.
    const claimBytes = `${JSON.stringify(
      { schemaVersion: 1, kind: "claim", id: "C-0001", text: "seed" },
      null,
      2,
    )}\n`;
    const canonicalHash = revisionHash(JSON.parse(claimBytes) as Record<string, unknown>);
    const byteHash = sha256Hex(claimBytes);
    mkdirSync(join(root, "claims"), { recursive: true });
    const seedTx: TransactionRecord = {
      schemaVersion: 1,
      transactionId: "tx-seed",
      phase: "commit" as const,
      ts: "2026-10-17T12:00:00Z",
      author: { id: "agent-1" },
      baseRevisions: [
        {
          entity: { kind: "claim", id: "C-0001" },
          revision: "r",
          canonicalHash,
          byteHash,
          canonicalization: "canonical-json.v1",
        },
      ],
      changes: [
        {
          path: "claims/C-0001.json",
          operation: "create" as const,
          newByteHash: byteHash,
          newCanonicalHash: canonicalHash,
        },
      ],
      canonicalization: "canonical-json.v1",
      eventId: "ev-seed",
    };
    const seedResult = await ledger.commitTransaction({
      transaction: seedTx,
      event: event("ev-seed", "seed"),
      contents: { "claims/C-0001.json": claimBytes },
    });
    assert.equal(seedResult.accepted, true, seedResult.problems.join("; "));
    git(["add", "."]);
    git(["commit", "-q", "-m", "seed"]);

    // Two branches append events with the SAME id but different payloads.
    git(["checkout", "-q", "-b", "side"]);
    const onSide = await ledger.append(event("ev-dup", "version from side"));
    assert.equal(onSide.accepted, true);
    git(["add", "."]);
    git(["commit", "-q", "-m", "side event"]);
    git(["checkout", "-q", "main"]);
    const onMain = await ledger.append(event("ev-dup", "version from main"));
    assert.equal(onMain.accepted, true);
    git(["add", "."]);
    git(["commit", "-q", "-m", "main event"]);

    // Both branch tips survive.
    assert.match(git(["rev-parse", "--verify", "main"]).trim(), /^[0-9a-f]{40}$/);
    assert.match(git(["rev-parse", "--verify", "side"]).trim(), /^[0-9a-f]{40}$/);

    // Merging is a conflict: git refuses, nothing is chosen silently.
    const mergeOutput = git(["merge", "--no-edit", "side"], { allowFailure: true });
    const conflicted = readFileSync(join(root, "ledger/events.jsonl"), "utf8");
    const mergeFailed = !execFileSync("git", ["status", "--porcelain"], {
      cwd: root,
      encoding: "utf8",
    })
      .split("\n")
      .every((line) => line === "" || !line.startsWith("UU"));
    // Either git conflicted (markers present) or it auto-kept both lines; both
    // payloads must exist in the working tree either way.
    const bothPresent =
      conflicted.includes("version from main") && conflicted.includes("version from side");
    assert.ok(
      bothPresent,
      `both payloads must survive; merge output: ${mergeOutput}; unmerged: ${mergeFailed}`,
    );

    // The ledger detects the divergence: conflicting payload under one id.
    const drift = await ledger.check();
    assert.ok(
      drift.drift.some(
        (d) => d.kind === "event-id-conflict" || d.kind === "truncated-journal-line",
      ),
      `expected conflict or unparseable conflict markers, got: ${JSON.stringify(drift.drift)}`,
    );
    assert.ok(drift.conflicts.length >= 1, "the conflicting id is surfaced as a conflict");
    // check() is read-only: the conflicted file was not rewritten.
    assert.ok(
      readFileSync(join(root, "ledger/events.jsonl"), "utf8").includes("version from side"),
    );

    // Human decision: the operator resolves the conflicted file by keeping
    // main's payload (dropping side's and the markers) and records the choice
    // as a NEW event. Nothing was chosen by the system; this edit is the
    // human decision, and the event is its traceable record.
    const resolvedLines = conflicted
      .split("\n")
      .map((line) => line.trim())
      .filter(
        (line) =>
          line.length > 0 &&
          !line.startsWith("<<<<<<<") &&
          !line.startsWith("=======") &&
          !line.startsWith(">>>>>>>") &&
          !line.includes("version from side"),
      );
    writeFileSync(join(root, "ledger/events.jsonl"), `${resolvedLines.join("\n")}\n`, "utf8");
    const reconciliation = await ledger.append({
      ...event("ev-reconcile", "human decision: keep main's payload for ev-dup"),
      type: "correction" as const,
    });
    assert.equal(reconciliation.accepted, true, reconciliation.problems.join("; "));
    const resolved = readFileSync(join(root, "ledger/events.jsonl"), "utf8");
    assert.ok(resolved.includes("ev-reconcile"));
    assert.ok(!resolved.includes("<<<<<<<"), "conflict markers are gone after resolution");
    git(["add", "."]);
    git(["commit", "-q", "-m", "reconcile ev-dup"]);
    const after = await ledger.check();
    assert.deepEqual(
      after.conflicts,
      [],
      `conflicts must be resolved by the new event, got: ${JSON.stringify(after)}`,
    );

    // Both histories and the reconciliation commit remain reachable.
    const graph = git(["log", "--all", "--oneline"]);
    assert.match(graph, /seed/);
    assert.match(graph, /side event/);
    assert.match(graph, /main event/);
    assert.match(graph, /reconcile ev-dup/);
  });

  it("detects a committed transaction whose event line disappeared (journal modified)", async () => {
    const claimBytes = `${JSON.stringify({ schemaVersion: 1, kind: "claim", id: "C-0001", text: "x" }, null, 2)}\n`;
    const canonicalHash = revisionHash(JSON.parse(claimBytes) as Record<string, unknown>);
    const byteHash = sha256Hex(claimBytes);
    const seedTx: TransactionRecord = {
      schemaVersion: 1,
      transactionId: "tx-seed",
      phase: "commit" as const,
      ts: "2026-10-17T12:00:00Z",
      author: { id: "agent-1" },
      baseRevisions: [
        {
          entity: { kind: "claim", id: "C-0001" },
          revision: "r",
          canonicalHash,
          byteHash,
          canonicalization: "canonical-json.v1",
        },
      ],
      changes: [
        {
          path: "claims/C-0001.json",
          operation: "create" as const,
          newByteHash: byteHash,
          newCanonicalHash: canonicalHash,
        },
      ],
      canonicalization: "canonical-json.v1",
      eventId: "ev-seed",
    };
    const seedResult = await ledger.commitTransaction({
      transaction: seedTx,
      event: event("ev-seed", "seed"),
      contents: { "claims/C-0001.json": claimBytes },
    });
    assert.equal(seedResult.accepted, true, seedResult.problems.join("; "));
    // Simulate a lost event line (e.g. a bad merge dropped it).
    const journal = readFileSync(join(root, "ledger/events.jsonl"), "utf8");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(root, "ledger/events.jsonl"), "", "utf8");
    void journal;
    const drift = await ledger.check();
    const missing = drift.drift.find((d) => d.kind === "missing-event");
    assert.ok(missing, `expected missing-event, got: ${JSON.stringify(drift.drift)}`);
    assert.match(missing?.detail ?? "", /journal was modified or the event was lost/);
  });
});
