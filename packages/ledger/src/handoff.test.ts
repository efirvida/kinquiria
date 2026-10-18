import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { CheckDimension, CheckRecord, RevisionRef } from "@gentle-science/core";
import { FileLedger, sha256Hex } from "./engine.js";
import { buildHandoff, renderHandoffMarkdown } from "./handoff.js";
import { type FileChange, revisionHash } from "./transactions.js";

const sha = (b: string) => `sha256:${createHash("sha256").update(b, "utf8").digest("hex")}`;

function entity(dir: string, kind: string, id: string, extra: Record<string, unknown>) {
  const content: Record<string, unknown> = { schemaVersion: 1, kind, id, ...extra };
  content.canonicalHash = revisionHash(content);
  return {
    path: `${dir}/${id}.json`,
    bytes: `${JSON.stringify(content, null, 2)}\n`,
    ref: { kind, id },
  };
}
const claim = (id: string, text = "claim") =>
  entity("claims", "claim", id, { text, questionIds: ["Q-0001"] });
const question = () => entity("questions", "question", "Q-0001", { text: "q" });
const link = (id: string, claimId: string) =>
  entity("evidence-links", "evidence-link", id, {
    claimId,
    relation: "supports",
    target: { kind: "source", id: "S-0001" },
    locator: {
      asset: `asset:sha256:${"9".repeat(64)}`,
      selectors: [{ type: "TextQuoteSelector", exact: "x", prefix: "", suffix: "" }],
    },
  });
const decision = (id: string, base: string, status: string, rationale: string) =>
  entity("decisions", "decision", id, { base, status, hypothesis: "h", criterion: "c", rationale });

function check(
  id: string,
  subject: RevisionRef,
  outcome: CheckRecord["outcome"],
  dimension: CheckDimension,
  inputs: RevisionRef[] = [],
) {
  const record = {
    kind: "check",
    id,
    dimension,
    subject,
    inputs,
    procedure: { id: "proc.test", version: "1.0.0" },
    performedBy: { id: "reviewer-1", exposure: "blind" },
    outcome,
    reason: "fixture",
    limitations: ["fixture"],
  };
  return {
    path: `checks/${id}.json`,
    bytes: `${JSON.stringify(record, null, 2)}\n`,
    ref: { kind: "check", id },
  };
}

let root: string;
let ledger: FileLedger;
beforeEach(() => {
  root = join(tmpdir(), `m4-handoff-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(`${root}-x`, { recursive: true, force: true });
});

async function commit(tx: string, items: ReturnType<typeof entity>[]) {
  const changes: FileChange[] = items.map((e) => ({
    path: e.path,
    operation: "create",
    newByteHash: sha256Hex(e.bytes),
    newCanonicalHash: revisionHash(JSON.parse(e.bytes) as Record<string, unknown>),
  }));
  const r = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: tx,
      phase: "commit",
      ts: "2026-10-17T12:00:00Z",
      author: { id: "a" },
      baseRevisions: changes.map((c) => ({
        entity: { kind: "claim", id: "C-0001" },
        revision: "r",
        canonicalHash: c.newCanonicalHash as string,
        byteHash: c.newByteHash as string,
        canonicalization: "canonical-json.v1",
      })),
      changes,
      canonicalization: "canonical-json.v1",
      eventId: `ev-${tx}`,
    },
    event: {
      schemaVersion: 1,
      id: `ev-${tx}`,
      ts: "2026-10-17T12:00:01Z",
      type: "derivation",
      activity: { kind: "synthesis", instrument: "t@0.1.0", capabilityVersion: "0.1.0" },
      used: [],
      generated: items.map((e) => e.ref),
      agent: { id: "a" },
      outcome: "success",
    },
    contents: Object.fromEntries(items.map((e) => [e.path, e.bytes])),
  });
  assert.equal(r.accepted, true, r.problems.join("; "));
}

async function seed() {
  const c1 = claim("C-0001"),
    c2 = claim("C-0002"),
    l1 = link("L-0001", "C-0001");
  await commit("tx1", [question(), c1, c2, l1]);
  await commit("tx2", [
    decision("D-0001", "Q-0001", "chosen", "kept: fits data"),
    decision("D-0002", "Q-0001", "discarded", "dropped: worse residual"),
    decision("D-0003", "Q-0001", "open", "undecided"),
  ]);
  await ledger.reindex();
  const rev = (kind: string, id: string): string =>
    ledger.indexedEntities().find((e) => e.kind === kind && e.id === id)?.byteHash as string;
  await commit("tx3", [
    check(
      "CHK-1",
      { kind: "claim", id: "C-0001", revision: rev("claim", "C-0001") },
      "pass",
      "semantic-support",
    ),
    check(
      "CHK-2",
      { kind: "claim", id: "C-0002", revision: rev("claim", "C-0002") },
      "fail",
      "semantic-support",
    ),
    check(
      "CHK-3",
      { kind: "claim", id: "C-0001", revision: rev("claim", "C-0001") },
      "inconclusive",
      "locator-validity",
    ),
    check(
      "CHK-4",
      { kind: "claim", id: "C-0002", revision: sha("old-revision") },
      "pass",
      "locator-validity",
    ),
  ]);
}

const runEntity = (id: string, extra: Record<string, unknown>) =>
  entity("runs", "run", id, { command: "python3 fit.py", backend: "sim", ...extra });

describe("buildHandoff", () => {
  it("lists active runs with their handle and failed/blocked runs with reason, never as done", async () => {
    await commit("tx1", [
      runEntity("R-0001", { state: "running", handle: "sim-job-1", grantId: "G-1" }),
      runEntity("R-0002", { state: "failed", failure: "handle_unknown", handle: "sim-job-2" }),
      runEntity("R-0003", { state: "blocked", blockedReason: "cost exceeds grant remaining" }),
      runEntity("R-0004", { state: "done", actualCost: 2 }),
    ]);
    const h = await buildHandoff(ledger);
    assert.deepEqual(
      h.runs.active.map((r) => [r.id, r.state, r.handle]),
      [["R-0001", "running", "sim-job-1"]],
    );
    assert.deepEqual(
      h.runs.failed.map((r) => [r.id, r.state, r.reason]),
      [
        ["R-0002", "failed", "handle_unknown"],
        ["R-0003", "blocked", "cost exceeds grant remaining"],
      ],
    );
    const md = renderHandoffMarkdown(h);
    assert.match(md, /R-0001.*sim-job-1/);
    assert.match(md, /R-0003.*cost exceeds grant remaining/);
    assert.doesNotMatch(md, /R-0004.*(open|failed)/);
  });

  it("records a run with no compute status as recorded, never as failed", async () => {
    await commit("tx1", [
      entity("runs", "run", "R-0001", {
        activity: { kind: "extraction", tool: "pdftotext -layout" },
        result: { pages: 3 },
      }),
      runEntity("R-0002", { state: "failed", failure: "boom" }),
    ]);
    const h = await buildHandoff(ledger);
    assert.deepEqual(
      h.runs.failed.map((r) => r.id),
      ["R-0002"],
    );
    assert.deepEqual(
      h.runs.recorded.map((r) => [r.id, r.activityKind, r.tool]),
      [["R-0001", "extraction", "pdftotext -layout"]],
    );
    const md = renderHandoffMarkdown(h);
    assert.match(md, /Recorded runs \(no compute status\)/);
    assert.match(md, /R-0001.*extraction.*pdftotext -layout/);
    assert.doesNotMatch(md, /R-0001.*(unknown|failed)/);
  });

  it("lists every claim, including those with no question, with links, qualifiers and checks", async () => {
    const rel = (id: string, claimId: string, relation: string, extra = {}) =>
      entity("evidence-links", "evidence-link", id, {
        claimId,
        relation,
        target: { kind: "source", id: "S-0001" },
        ...extra,
      });
    await commit("tx1", [
      entity("claims", "claim", "C-0002", { text: "refuted claim", questionIds: [] }),
      entity("claims", "claim", "C-0001", {
        text: "orphan claim",
        scope: "only at 300 K",
        questionIds: [],
      }),
      rel("L-0002", "C-0002", "refutes"),
      rel("L-0001", "C-0001", "mentions", { qualifier: { value: "limits", by: "tester" } }),
    ]);
    await ledger.reindex();
    const rev = (kind: string, id: string): string =>
      ledger.indexedEntities().find((e) => e.kind === kind && e.id === id)?.byteHash as string;
    await commit("tx2", [
      check(
        "CHK-1",
        { kind: "evidence-link", id: "L-0002", revision: rev("evidence-link", "L-0002") },
        "pass",
        "semantic-support",
      ),
      check(
        "CHK-2",
        { kind: "claim", id: "C-0001", revision: sha("old") },
        "pass",
        "locator-validity",
      ),
    ]);
    const h = await buildHandoff(ledger);
    assert.deepEqual(
      h.claims.map((c) => c.id),
      ["C-0001", "C-0002"],
    );
    const [c1, c2] = h.claims;
    assert.equal(c1?.text, "orphan claim");
    assert.equal(c1?.scope, "only at 300 K");
    assert.deepEqual(c1?.checks, [], "stale check does not apply to the current revision");
    assert.equal(c1?.note, undefined);
    assert.equal(c1?.links[0]?.qualifier?.value, "limits");
    assert.equal(c1?.links[0]?.qualifier?.by, "tester");
    assert.equal(c2?.note, "no supporting link; refuted by L-0002");
    assert.deepEqual(
      c2?.links[0]?.checks.map((k) => [
        k.dimension,
        k.outcome,
        k.performedBy.id,
        k.performedBy.exposure,
      ]),
      [["semantic-support", "pass", "reviewer-1", "blind"]],
    );
    const md = renderHandoffMarkdown(h);
    assert.match(md, /C-0001.*orphan claim/);
    assert.match(md, /only at 300 K/);
    assert.match(md, /L-0001.*mentions.*limits.*tester.*source S-0001/);
    assert.match(md, /no supporting link; refuted by L-0002/);
    assert.match(md, /semantic-support.*pass.*reviewer-1.*blind/);
  });

  it("names the dimensions never run on any subject and defines the catalogue", async () => {
    await seed();
    const h = await buildHandoff(ledger);
    assert.deepEqual(h.dimensions.neverRun, [
      "execution-reproduction",
      "methodological-assessment",
    ]);
    assert.deepEqual(
      h.dimensions.catalogue.map((d) => d.dimension),
      [
        "locator-validity",
        "semantic-support",
        "execution-reproduction",
        "methodological-assessment",
      ],
    );
    assert.ok(h.dimensions.catalogue.every((d) => d.meaning.length > 0));
    const md = renderHandoffMarkdown(h);
    assert.match(md, /Never run on any subject: execution-reproduction, methodological-assessment/);
    assert.match(md, /semantic-support.*supports, refutes or merely mentions/);
  });

  it("makes pending, failed and stale checks visible per dimension", async () => {
    await seed();
    const h = await buildHandoff(ledger);
    const q = h.questions.find((x) => x.id === "Q-0001");
    assert.ok(q);
    const key = (o: { subject: { id: string }; dimension: string; reason: string }) =>
      `${o.subject.id}/${o.dimension}/${o.reason}`;
    const open = q.open.map(key);
    assert.ok(open.includes("C-0001/locator-validity/inconclusive"));
    assert.ok(
      open.includes("C-0002/locator-validity/stale"),
      "history exists, none applies to current revision",
    );
    assert.ok(open.includes("L-0001/semantic-support/not_run"));
    assert.deepEqual(q.failed.map(key), ["C-0002/semantic-support/fail"]);
    assert.ok(!JSON.stringify(h).toLowerCase().includes('"verified"'));
  });

  it("lists every branch, including discarded and open ones", async () => {
    await seed();
    const h = await buildHandoff(ledger);
    const g = h.branches.find((b) => b.base === "Q-0001");
    assert.ok(g);
    assert.deepEqual(g.attempts.map((a) => `${a.id}:${a.status}`).sort(), [
      "D-0001:chosen",
      "D-0002:discarded",
      "D-0003:open",
    ]);
    assert.match(g.attempts.find((a) => a.id === "D-0002")?.rationale ?? "", /worse residual/);
  });

  it("is deterministic and survives a cold start on an exported copy", async () => {
    await seed();
    const original = await buildHandoff(ledger);
    const target = `${root}-x`;
    const exp = await ledger.exportReadable(target);
    assert.deepEqual(exp.problems, []);
    const fresh = new FileLedger(target);
    const cold = await buildHandoff(fresh);
    assert.deepEqual(cold, original);
    assert.equal(renderHandoffMarkdown(cold), renderHandoffMarkdown(original));
    const md = renderHandoffMarkdown(cold);
    for (const needle of [
      "C-0001",
      "C-0002",
      "L-0001",
      "D-0001",
      "D-0002",
      "D-0003",
      "stale",
      "not_run",
    ]) {
      assert.ok(md.includes(needle), `markdown names ${needle}`);
    }
    assert.ok(cold.limits.length > 0 && md.includes("Limits"));
  });

  it("puts drift first and marks the handoff not ok", async () => {
    await seed();
    writeFileSync(
      join(root, "claims/C-0001.json"),
      `${JSON.stringify({ schemaVersion: 1, kind: "claim", id: "C-0001", text: "edited by hand" })}\n`,
    );
    const h = await buildHandoff(ledger);
    assert.equal(h.integrity.ok, false);
    assert.ok(h.integrity.drift.length > 0);
    assert.ok(
      renderHandoffMarkdown(h).indexOf("Integrity") <
        renderHandoffMarkdown(h).indexOf("Open checks"),
    );
  });
});
