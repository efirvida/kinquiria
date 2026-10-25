import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import type { CheckRecord } from "@gentle-science/core";
import { FileLedger, sha256Hex } from "./engine.js";
import { revisionHash } from "./transactions.js";

let root: string;
let ledger: FileLedger;
const subject = { kind: "claim", id: "C-1" } as const;
let serial: number;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "finding-lifecycle-"));
  ledger = new FileLedger(root);
  serial = 0;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function store(
  kind: "claim" | "check",
  id: string,
  extra: Record<string, unknown>,
  base?: string,
  author = "author",
): Promise<string> {
  const bytes = JSON.stringify({ kind, id, ...extra });
  const hash = sha256Hex(bytes);
  const path = `${kind}s/${id}.json`;
  const tx = `tx-${serial++}`;
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: tx,
      phase: "commit",
      ts: "2026-10-17T12:00:00Z",
      author: { id: author },
      baseRevisions: [],
      canonicalization: "canonical-json.v1",
      eventId: tx,
      changes: [
        {
          path,
          operation: base ? "replace" : "create",
          ...(base ? { baseByteHash: base } : {}),
          newByteHash: hash,
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id: tx,
      ts: "2026-10-17T12:00:00Z",
      type: "derivation",
      activity: { kind: "synthesis", instrument: "fixture@1", capabilityVersion: "1" },
      used: [],
      generated: [{ kind, id }],
      agent: { id: author },
      outcome: "success",
    },
    contents: { [path]: bytes },
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
  return hash;
}
async function review(
  id: string,
  revision: string,
  outcome: CheckRecord["outcome"],
  reviewer = "reviewer",
  dimension: CheckRecord["dimension"] = "semantic-support",
) {
  await store("check", id, {
    dimension,
    subject: { ...subject, revision },
    inputs: [],
    procedure: { id: "review", version: "1" },
    performedBy: { id: reviewer, exposure: "mechanical" },
    outcome,
    reason: "fixture",
    limitations: [],
  });
}

it("reports open, then addressed after a revision without requiring reindex", async () => {
  const v1 = await store("claim", "C-1", { text: "v1" });
  await review("fail", v1, "fail");
  assert.deepEqual(await ledger.findings(subject), [
    {
      findingCheckId: "fail",
      dimension: "semantic-support",
      failingRevision: v1,
      currentRevision: v1,
      status: "open",
      limitations: [],
    },
  ]);
  const v2 = await store("claim", "C-1", { text: "v2" }, v1);
  assert.deepEqual(await ledger.findings(subject), [
    {
      findingCheckId: "fail",
      dimension: "semantic-support",
      failingRevision: v1,
      currentRevision: v2,
      status: "addressed",
      limitations: [],
    },
  ]);
});

for (const reviewer of ["reviewer", "author", "separate"]) {
  it(`requires separation from failing reviewer and revision author: ${reviewer}`, async () => {
    const v1 = await store("claim", "C-1", { text: "v1" });
    await review("fail", v1, "fail");
    const v2 = await store("claim", "C-1", { text: "v2" }, v1);
    await review("pass", v2, "pass", reviewer);
    const [finding] = await ledger.findings(subject);
    assert.equal(finding?.status, reviewer === "separate" ? "confirmed" : "addressed");
    assert.equal(finding?.confirmingCheckId, reviewer === "separate" ? "pass" : undefined);
    assert.deepEqual(finding?.limitations, []);
  });
}
for (const outcome of ["fail", "inconclusive", "not_run"] as const) {
  it(`a later ${outcome} does not confirm; later failure is a new finding`, async () => {
    const v1 = await store("claim", "C-1", { text: "v1" });
    await review("fail", v1, "fail");
    const v2 = await store("claim", "C-1", { text: "v2" }, v1);
    await review("later", v2, outcome, "separate");
    const findings = await ledger.findings(subject);
    assert.equal(findings[0]?.status, "addressed");
    assert.equal(findings[0]?.confirmingCheckId, undefined);
    assert.equal(findings.length, outcome === "fail" ? 2 : 1);
    if (outcome === "fail") assert.equal(findings[1]?.status, "open");
  });
}
it("a failure after confirmation creates a new finding without erasing confirmation", async () => {
  const v1 = await store("claim", "C-1", { text: "v1" });
  await review("fail", v1, "fail");
  const v2 = await store("claim", "C-1", { text: "v2" }, v1);
  await review("pass", v2, "pass", "separate");
  const v3 = await store("claim", "C-1", { text: "v3" }, v2);
  await review("again", v3, "fail", "separate");
  const findings = await ledger.findings(subject);
  assert.deepEqual(
    findings.map((f) => f.status),
    ["confirmed", "open"],
  );
  assert.equal(findings[0]?.confirmingCheckId, "pass");
  assert.equal(findings[1]?.findingCheckId, "again");
});
it("unknown revision ordering never confirms and reports a limitation", async () => {
  const current = await store("claim", "C-1", { text: "current" });
  await review("fail", "unknown-revision", "fail");
  await review("pass", current, "pass", "separate");
  const [finding] = await ledger.findings(subject);
  assert.equal(finding?.status, "addressed");
  assert.equal(finding?.confirmingCheckId, undefined);
  assert.deepEqual(finding?.limitations, [
    "Revision ordering could not be established from admitted history.",
  ]);
});
it("does not confirm on the same revision or another dimension or subject", async () => {
  const v1 = await store("claim", "C-1", { text: "v1" });
  await review("fail", v1, "fail");
  await review("same", v1, "pass", "separate");
  assert.equal((await ledger.findings(subject))[0]?.status, "open");
  const v2 = await store("claim", "C-1", { text: "v2" }, v1);
  await review("other-dimension", v2, "pass", "separate", "locator-validity");
  assert.equal((await ledger.findings(subject))[0]?.status, "addressed");
  assert.deepEqual(await ledger.findings(subject, "locator-validity"), []);
  assert.deepEqual(await ledger.findings({ kind: "claim", id: "other" }), []);
  assert.equal((await ledger.checks(subject)).length, 3, "existing historical query is unchanged");
});

it("follows a nonadjacent revision chain and uses the reviewed revision's author", async () => {
  const v1 = await store("claim", "C-1", { text: "v1" });
  await review("fail", v1, "fail");
  const v2 = await store("claim", "C-1", { text: "v2" }, v1, "middle-author");
  const v3 = await store("claim", "C-1", { text: "v3" }, v2, "new-author");
  await review("pass", v3, "pass", "middle-author");
  const [finding] = await ledger.findings(subject);
  assert.equal(finding?.status, "confirmed");
  assert.equal(finding?.confirmingCheckId, "pass");
  assert.equal(finding?.currentRevision, v3);
  assert.deepEqual(finding?.limitations, []);
});

it("reports ambiguous repeated revision hashes instead of inventing an occurrence", async () => {
  const v1 = await store("claim", "C-1", { text: "v1" });
  await review("fail", v1, "fail");
  const v2 = await store("claim", "C-1", { text: "v2" }, v1);
  await review("pass", v2, "pass", "separate");
  await store("claim", "C-1", { text: "v1" }, v2);
  const [finding] = await ledger.findings(subject);
  assert.equal(finding?.status, "addressed");
  assert.equal(finding?.confirmingCheckId, undefined);
  assert.equal(finding?.currentRevision, v1);
  assert.deepEqual(finding?.limitations, [
    "Revision ordering could not be established from admitted history.",
  ]);
});
