import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { type CheckRecord, decideLocatorValidity } from "@gentle-science/core";
import * as api from "./index.js";

let root: string;
let ledger: api.FileLedger;
let drafts: InstanceType<typeof api.DraftClaims>;
const claim = { id: "C-1", text: "Supplied, not extracted here", questionIds: [] };
const evidence: api.EvidenceLinkRecord = {
  id: "E-1",
  claimId: "C-1",
  relation: "supports",
  target: { kind: "source", id: "S-1" },
  locator: {
    assetId: "sha256:paper",
    selectors: [
      {
        type: "FragmentSelector",
        conformsTo: "http://tools.ietf.org/rfc/rfc3778",
        value: "page=1",
      },
      { type: "TextQuoteSelector", exact: "supplied quote" },
    ],
  },
};
const context = { transactionId: "promote-1", ts: "2026-10-18T12:00:00Z", agent: { id: "tester" } };
async function source(title: string, replace = false) {
  const bytes = JSON.stringify({ kind: "source", id: "S-1", title });
  const prior = ledger.indexedEntities().find((e) => e.id === "S-1");
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: `source-${title}`,
      phase: "commit",
      ts: context.ts,
      author: context.agent,
      canonicalization: api.CANONICALIZATION_VERSION,
      baseRevisions: [],
      eventId: `source-${title}`,
      changes: [
        {
          path: "sources/S-1.json",
          operation: replace ? "replace" : "create",
          ...(prior ? { baseByteHash: prior.byteHash } : {}),
          newByteHash: api.sha256Hex(bytes),
          newCanonicalHash: api.revisionHash(JSON.parse(bytes)),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id: `source-${title}`,
      ts: context.ts,
      type: "derivation",
      activity: { kind: "fetch", instrument: "fixture", capabilityVersion: "1" },
      used: [],
      generated: [evidence.target],
      agent: context.agent,
      outcome: "success",
    },
    contents: { "sources/S-1.json": bytes },
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
  await ledger.reindex();
}
beforeEach(async () => {
  mkdirSync("tmp", { recursive: true });
  root = mkdtempSync("tmp/drafts-");
  ledger = new api.FileLedger(root);
  await source("v1");
  drafts = new api.DraftClaims(ledger);
});
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});
async function staged() {
  const draft = await drafts.stage(claim, evidence);
  const check: CheckRecord = {
    id: "CHK-1",
    dimension: "locator-validity",
    subject: draft.subject,
    inputs: [draft.target],
    procedure: { id: "locator", version: "1" },
    performedBy: { id: "tool", exposure: "mechanical" },
    outcome: "pass",
    reason: "the quote was found inside the addressed region",
    limitations: [],
  };
  return { draft, check };
}
it("stages supplied evidence without ledger writes and promotes a current matching pass", async () => {
  const before = ledger.eventLines();
  const { draft, check } = await staged();
  assert.equal(draft.path, "claims/draft/C-1.json");
  assert.deepEqual(new api.DraftClaims(ledger).inspect("C-1")?.evidence, evidence);
  assert.deepEqual(ledger.eventLines(), before);
  assert.equal(ledger.indexedEntities().length, 1);
  assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
  const result = await drafts.promote("C-1", check, context);
  assert.equal(result.accepted, true, result.problems.join("; "));
  await ledger.reindex();
  assert.equal(ledger.eventLines().length, before.length + 1);
  assert.deepEqual(
    ledger
      .indexedEntities()
      .map((e) => e.kind)
      .sort(),
    ["check", "claim", "evidence-link", "source"],
  );
  assert.equal(
    (await ledger.lineage("C-1")).find((n) => n.entity.kind === "evidence-link")?.locator?.page,
    "1",
  );
  assert.equal((await ledger.checks(draft.subject, draft.subject.revision))[0]?.outcome, "pass");
  assert.deepEqual(await ledger.check(), { drift: [], conflicts: [] });
});
for (const rule of [
  "wrong page",
  "wrong number",
  "wrong paper",
  "not run",
  "dimension",
  "target",
  "revision",
  "stale",
  "missing input",
  "invalid locator",
  "invalid check",
] as const) {
  it(`keeps ${rule} draft with visible reason and no entity/event changes`, async () => {
    const { check } = await staged();
    let attempted: CheckRecord = check;
    if (["wrong page", "wrong number", "wrong paper", "not run"].includes(rule)) {
      attempted = {
        ...check,
        ...decideLocatorValidity({
          attempted: rule !== "not run",
          assetAvailable: true,
          structureResolves: true,
          quote: rule === "wrong page" ? "elsewhere" : "nowhere",
        }),
      };
    }
    if (rule === "dimension") attempted = { ...check, dimension: "semantic-support" };
    if (rule === "target") attempted = { ...check, subject: { ...check.subject, id: "E-other" } };
    if (rule === "revision")
      attempted = { ...check, subject: { ...check.subject, revision: "old" } };
    if (rule === "stale") await source("v2", true);
    if (rule === "missing input")
      attempted = {
        ...check,
        inputs: [...check.inputs, { kind: "asset", id: "missing", revision: "old" }],
      };
    if (rule === "invalid locator")
      await drafts.stage(claim, {
        ...evidence,
        locator: { assetId: "sha256:paper", selectors: [] },
      });
    if (rule === "invalid check") attempted = { ...check, reason: "" };
    const entities = ledger.indexedEntities();
    const events = ledger.eventLines();
    const transactions = ledger.watermark().committedTransactions;
    const result = await drafts.promote("C-1", attempted, context);
    assert.equal(result.accepted, false);
    assert.ok(result.problems.length > 0);
    if (["wrong page", "wrong number", "wrong paper", "not run"].includes(rule)) {
      assert.deepEqual(result.problems, [`locator ${attempted.outcome}: ${attempted.reason}`]);
    }
    assert.deepEqual(drafts.inspect("C-1")?.problems, result.problems);
    assert.equal(drafts.inspect("C-1")?.claim.text, claim.text);
    assert.ok(drafts.inspect("C-1")?.evidence.locator);
    await ledger.reindex();
    assert.deepEqual(ledger.indexedEntities(), entities);
    assert.deepEqual(ledger.eventLines(), events);
    assert.equal(ledger.watermark().committedTransactions, transactions);
  });
}
for (const field of ["id", "kind"] as const) {
  it(`rejects edited evidence target ${field} despite a fresh subject and old current pin`, async () => {
    const { draft, check } = await staged();
    const changedEvidence: api.EvidenceLinkRecord = {
      ...evidence,
      target:
        field === "id"
          ? { ...evidence.target, id: "S-never-admitted" }
          : { ...evidence.target, kind: "asset" },
    };
    const changed = await drafts.stage(claim, changedEvidence);
    // Drafts are inspectable/editable files: retain the old pin with the edited evidence.
    writeFileSync(join(root, draft.path), JSON.stringify({ ...changed, target: draft.target }));
    const entities = ledger.indexedEntities();
    const events = ledger.eventLines();
    const transactions = ledger.watermark().committedTransactions;
    const result = await drafts.promote("C-1", { ...check, subject: changed.subject }, context);
    assert.equal(result.accepted, false);
    assert.deepEqual(result.problems, [
      "draft evidence target does not match the pinned target identity",
    ]);
    assert.deepEqual(drafts.inspect("C-1")?.problems, result.problems);
    assert.deepEqual(drafts.inspect("C-1")?.evidence, changedEvidence);
    assert.deepEqual(drafts.inspect("C-1")?.claim, claim);
    await ledger.reindex();
    assert.deepEqual(ledger.indexedEntities(), entities);
    assert.deepEqual(ledger.eventLines(), events);
    assert.equal(ledger.watermark().committedTransactions, transactions);
  });
}
it("rejects an old pass after restaging a changed valid locator", async () => {
  const { check } = await staged();
  const changed = await drafts.stage(claim, {
    ...evidence,
    locator: {
      ...evidence.locator,
      selectors: [
        {
          type: "FragmentSelector",
          conformsTo: "http://tools.ietf.org/rfc/rfc3778",
          value: "page=2",
        },
      ],
    },
  });
  const entities = ledger.indexedEntities();
  const events = ledger.eventLines();
  const transactions = ledger.watermark().committedTransactions;
  const result = await drafts.promote("C-1", check, context);
  assert.equal(result.accepted, false);
  assert.deepEqual(result.problems, ["check does not match the draft evidence locator revision"]);
  assert.deepEqual(drafts.inspect("C-1")?.evidence, changed.evidence);
  assert.deepEqual(drafts.inspect("C-1")?.problems, result.problems);
  await ledger.reindex();
  assert.deepEqual(ledger.indexedEntities(), entities);
  assert.deepEqual(ledger.eventLines(), events);
  assert.equal(ledger.watermark().committedTransactions, transactions);
});
it("retries promotion without new writes and retains exact revision-linked checks", async () => {
  const { draft, check } = await staged();
  assert.equal((await drafts.promote("C-1", check, context)).accepted, true);
  await ledger.reindex();
  const entities = ledger.indexedEntities();
  const events = ledger.eventLines();
  const transactions = ledger.watermark().committedTransactions;
  assert.equal((await drafts.promote("C-1", check, context)).accepted, true);
  await ledger.reindex();
  assert.deepEqual(ledger.indexedEntities(), entities);
  assert.deepEqual(ledger.eventLines(), events);
  assert.equal(ledger.watermark().committedTransactions, transactions);
  assert.equal(ledger.indexedEntity("evidence-links/E-1.json")?.byteHash, draft.subject.revision);
  assert.equal(ledger.indexedEntity("sources/S-1.json")?.byteHash, draft.target.revision);
  const reopened = new api.FileLedger(root);
  assert.deepEqual(await reopened.checks(draft.subject, draft.subject.revision), [
    { ...check, schemaVersion: 1, kind: "check" },
  ]);
});
it("records an optional mechanical check through stage and clears it on ordinary restage", async () => {
  const before = { events: ledger.eventLines(), count: ledger.watermark().committedTransactions };
  const { check } = await staged();
  const recorded = await drafts.stage(claim, evidence, (draft) => ({
    ...check,
    subject: draft.subject,
    inputs: [draft.target],
  }));
  assert.deepEqual(new api.DraftClaims(ledger).inspect(claim.id), recorded);
  assert.deepEqual(recorded.locatorCheck, check);
  const restaged = await drafts.stage(claim, evidence);
  assert.equal(restaged.locatorCheck, undefined);
  assert.deepEqual(
    { events: ledger.eventLines(), count: ledger.watermark().committedTransactions },
    before,
  );
  assert.equal((await drafts.promote(claim.id, check, context)).accepted, true);
});
for (const rule of ["dimension", "subject", "target", "schema"] as const) {
  it(`rejects a recorded draft check with mismatched ${rule} before saving`, async () => {
    const { draft, check } = await staged();
    const before = { events: ledger.eventLines(), count: ledger.watermark().committedTransactions };
    const bad: CheckRecord = {
      ...check,
      ...(rule === "dimension" ? { dimension: "semantic-support" as const } : {}),
      ...(rule === "subject" ? { subject: { ...check.subject, revision: "old" } } : {}),
      ...(rule === "target" ? { inputs: [] } : {}),
      ...(rule === "schema" ? { reason: "" } : {}),
    };
    await assert.rejects(drafts.stage(claim, evidence, () => bad));
    assert.deepEqual(drafts.inspect(claim.id), draft);
    assert.deepEqual(
      { events: ledger.eventLines(), count: ledger.watermark().committedTransactions },
      before,
    );
  });
}
it("excludes only intentional drafts and preserves ordinary and admitted integrity findings", async () => {
  const { check } = await staged();
  assert.equal((await drafts.promote("C-1", check, context)).accepted, true);
  writeFileSync(join(root, "claims/C-unrecorded.json"), "{}");
  writeFileSync(join(root, "claims/draft/foreign.json"), "{}");
  writeFileSync(join(root, "claims/C-1.json"), "{}");
  const report = await ledger.check();
  assert.deepEqual(report.drift.map((d) => [d.kind, d.path]).sort(), [
    ["content-hash-mismatch", "claims/C-1.json"],
    ["entity-without-event", "claims/C-unrecorded.json"],
    ["entity-without-event", "claims/draft/foreign.json"],
  ]);
});
