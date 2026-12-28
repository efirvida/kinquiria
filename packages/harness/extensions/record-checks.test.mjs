import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FileLedger, CANONICALIZATION_VERSION, revisionHash, sha256Hex } from "@kinquiria/ledger";
import { recordChecks } from "../dist/write-tools.js";

test("batch checks require one person confirmation, reject invalid batches without writes, retain separate checks", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-checks-test-")));
  try {
    const ledger = new FileLedger(join(root, "research"));
    const bytes = JSON.stringify({ kind: "claim", id: "C-1", text: "bounded", questionIds: [] });
    await ledger.commitTransaction({ transaction: { schemaVersion: 1, transactionId: "seed", phase: "commit", ts: "2026-10-25T12:00:00Z", author: { id: "fixture" }, canonicalization: CANONICALIZATION_VERSION, baseRevisions: [], eventId: "seed", changes: [{ path: "claims/C-1.json", operation: "create", newByteHash: sha256Hex(bytes), newCanonicalHash: revisionHash(JSON.parse(bytes)) }] }, event: { schemaVersion: 1, id: "seed", ts: "2026-10-25T12:00:00Z", type: "derivation", activity: { kind: "synthesis", instrument: "fixture", capabilityVersion: "1" }, used: [], generated: [{ kind: "claim", id: "C-1" }], agent: { id: "fixture" }, outcome: "success" }, contents: { "claims/C-1.json": bytes } });
    const check = id => ({ id, subject: { kind: "claim", id: "C-1", revision: sha256Hex(bytes) }, dimension: "semantic-support", inputs: [], procedure: { id: "panel", version: "1" }, performedBy: { id: "R1", exposure: "blind" }, outcome: "inconclusive", reason: "limited", limitations: [] });
    const request = { workspace: root, ledgerRoot: "research", checks: [check("CHK-1"), check("CHK-2")] };
    const journal = join(root, "research/ledger/journal");
    let confirms = 0; const ui = { hasUI: true, confirm: async () => { confirms++; return false; } };
    await assert.rejects(recordChecks(request, { ui: { ...ui, hasUI: false } }), /needs a person/);
    assert.equal((await recordChecks(request, { ui })).status, "declined"); assert.equal(confirms, 1);
    assert.equal(existsSync(join(root, "research/checks/CHK-1.json")), false);
    const before = await ledger.check();
    ui.confirm = async () => { confirms++; return true; };
    await assert.rejects(recordChecks({ ...request, checks: [check("../bad")] }, { ui }), /id/);
    assert.equal(confirms, 1); assert.deepEqual(await ledger.check(), before);
    const accepted = await recordChecks(request, { ui });
    assert.equal(accepted.status, "recorded"); assert.equal(confirms, 2);
    assert.equal((await ledger.checks({ kind: "claim", id: "C-1" }, sha256Hex(bytes))).length, 2);
    assert.ok(readFileSync(join(root, "research/checks/CHK-1.json"), "utf8").includes('"blind"'));
    assert.ok(existsSync(journal));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
