import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  extra: Record<string, unknown> = {},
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
    ...extra,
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
  for (const suffix of ["-x", "-y", "-ev"])
    rmSync(`${root}${suffix}`, { recursive: true, force: true });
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

  it("leaves an exported copy byte-identical to its manifest after a handoff is built from it", async () => {
    await seed();
    const target = `${root}-x`;
    await ledger.exportReadable(target);
    await buildHandoff(new FileLedger(target));
    await buildHandoff(new FileLedger(target));
    const manifest = JSON.parse(readFileSync(join(target, "manifest.json"), "utf8")) as {
      files: Record<string, string>;
    };
    const raw = (p: string) =>
      `sha256:${createHash("sha256")
        .update(readFileSync(join(target, p)))
        .digest("hex")}`;
    const changed = Object.entries(manifest.files)
      .filter(([p, h]) => raw(p) !== h)
      .map(([p]) => p);
    assert.deepEqual(changed, [], "reading must not rewrite the record");
  });

  it("rewrites the watermark only when the indexed history changes", async () => {
    await seed();
    const path = join(root, "ledger/index/watermark.json");
    const before = readFileSync(path, "utf8");
    await new FileLedger(root).reindex();
    assert.equal(readFileSync(path, "utf8"), before);
    await commit("tx4", [claim("C-0009")]);
    await ledger.reindex();
    assert.notEqual(readFileSync(path, "utf8"), before);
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

const rlink = (
  id: string,
  claimId: string,
  relation: string,
  extra: Record<string, unknown> = {},
) =>
  entity("evidence-links", "evidence-link", id, {
    claimId,
    relation,
    target: { kind: "source", id: "S-0001" },
    locator: {
      asset: `asset:sha256:${"9".repeat(64)}`,
      selectors: [{ type: "TextQuoteSelector", exact: "x", prefix: "", suffix: "" }],
    },
    ...extra,
  });

const revOf = (kind: string, id: string): string =>
  ledger.indexedEntities().find((e) => e.kind === kind && e.id === id)?.byteHash as string;

const linkSubject = (id: string): RevisionRef => ({
  kind: "evidence-link",
  id,
  revision: revOf("evidence-link", id),
});

/** Claims C-0001..C-0005 covering every statement status. */
async function seedStatements() {
  await commit("tx1", [
    question(),
    entity("claims", "claim", "C-0001", {
      text: "BEM predicts thrust",
      scope: "scope: steady inflow",
      questionIds: ["Q-0001"],
    }),
    claim("C-0002"),
    claim("C-0003"),
    claim("C-0004"),
    claim("C-0005"),
    rlink("L-0001", "C-0001", "supports", {
      locator: {
        asset: `asset:sha256:${"9".repeat(64)}`,
        selectors: [
          { type: "TextQuoteSelector", exact: "thrust matches", prefix: "", suffix: "" },
          { type: "FragmentSelector", value: "page=1" },
        ],
      },
    }),
    rlink("L-0002", "C-0001", "mentions", {
      qualifier: { value: "limits", by: "agent-x" },
      locator: {
        asset: `asset:sha256:${"9".repeat(64)}`,
        selectors: [{ type: "TextQuoteSelector", exact: "only BEM", prefix: "", suffix: "" }],
      },
    }),
    rlink("L-0003", "C-0002", "refutes"),
    rlink("L-0004", "C-0003", "supports"),
    rlink("L-0005", "C-0003", "refutes"),
    rlink("L-0006", "C-0004", "supports"),
    rlink("L-0007", "C-0005", "supports"),
  ]);
  await ledger.reindex();
  await commit("tx2", [
    check("K-01", linkSubject("L-0001"), "pass", "locator-validity"),
    check("K-02", linkSubject("L-0001"), "pass", "semantic-support"),
    check("K-03", linkSubject("L-0002"), "pass", "semantic-support"),
    check("K-04", linkSubject("L-0004"), "pass", "locator-validity"),
    check("K-05", linkSubject("L-0004"), "pass", "semantic-support"),
    check("K-06", linkSubject("L-0006"), "pass", "locator-validity"),
    check("K-07", linkSubject("L-0007"), "pass", "locator-validity"),
    check("K-08", linkSubject("L-0007"), "pass", "semantic-support"),
    check("K-09", linkSubject("L-0007"), "fail", "semantic-support"),
  ]);
}

const bytesSha = (b: Buffer | string) => `sha256:${createHash("sha256").update(b).digest("hex")}`;

const EVIDENCE_PATHS = [
  "rev/a.json",
  "rev/b.png",
  "rev/missing.json",
  "../escape.json",
  "/etc/passwd",
];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x80, 0x81, 0x0d, 0x0a, 0xc3, 0x28]);

/** A claim, one supporting link, and one check per evidence pointer; evidence files under `${root}-ev`. */
async function seedEvidence() {
  await commit("tx1", [question(), claim("C-0001"), rlink("L-0001", "C-0001", "supports")]);
  await ledger.reindex();
  const subject: RevisionRef = { kind: "claim", id: "C-0001", revision: revOf("claim", "C-0001") };
  await commit(
    "tx2",
    EVIDENCE_PATHS.map((p, i) =>
      check(`K-0${i + 1}`, subject, "pass", "semantic-support", [], { evidence: p }),
    ),
  );
  mkdirSync(join(`${root}-ev`, "rev"), { recursive: true });
  writeFileSync(join(`${root}-ev`, "rev/a.json"), '{"ok":true}\n');
  writeFileSync(join(`${root}-ev`, "rev/b.png"), PNG);
  mkdirSync(join(root, "library/sources"), { recursive: true });
  writeFileSync(
    join(root, "library/sources/S-0001.json"),
    JSON.stringify({ id: "S-0001", title: "T", externalIds: [{ scheme: "doi", value: "10.1/x" }] }),
  );
}

describe("handoff statements and evidence (#57)", () => {
  it("states which item of the evidence file each check corresponds to, or that none is recorded", async () => {
    await seedEvidence();
    await commit("tx3", [
      check(
        "K-10",
        { kind: "claim", id: "C-0001", revision: revOf("claim", "C-0001") },
        "pass",
        "semantic-support",
        [],
        { evidence: "judge.json", evidenceItem: "R3" },
      ),
    ]);
    const h = await buildHandoff(ledger);
    const applied = h.claims[0]?.checks ?? [];
    assert.deepEqual(applied.find((k) => k.id === "K-10")?.evidence, {
      path: "judge.json",
      included: false,
      item: "R3",
    });
    assert.equal(applied.find((k) => k.id === "K-01")?.evidence?.item, undefined);
    const md = renderHandoffMarkdown(h);
    assert.match(md, /check K-10: .*evidence: judge\.json — item R3 \(not included/);
    assert.match(md, /check K-01: .*evidence: rev\/a\.json — item: none recorded \(/);
  });

  it("says what a limits link limits: claim, passage, page, who declared it and the note", async () => {
    await seedStatements();
    await commit("tx3", [
      rlink("L-0010", "C-0004", "mentions", {
        qualifier: { value: "limits", by: "agent-x", note: "excludes mean bias" },
        locator: {
          asset: `asset:sha256:${"9".repeat(64)}`,
          selectors: [
            { type: "TextQuoteSelector", exact: "relative only", prefix: "", suffix: "" },
            { type: "FragmentSelector", value: "page=9" },
          ],
        },
      }),
    ]);
    const h = await buildHandoff(ledger);
    const lim = h.statements.find((s) => s.claimId === "C-0001")?.limitations[0];
    assert.deepEqual(lim?.limits, { claimId: "C-0001", claimText: "BEM predicts thrust" });
    assert.equal(lim?.by, "agent-x");
    const l10 = h.claims.find((c) => c.id === "C-0004")?.links.find((l) => l.id === "L-0010");
    assert.equal(l10?.qualifier?.note, "excludes mean bias");
    assert.deepEqual(l10?.limits, { claimId: "C-0004", claimText: "claim" });
    assert.equal(h.statements.find((s) => s.claimId === "C-0004")?.limitations[0]?.page, "9");
    assert.equal(
      h.statements.find((s) => s.claimId === "C-0004")?.limitations[0]?.note,
      "excludes mean bias",
    );
    const md = renderHandoffMarkdown(h);
    assert.match(
      md,
      /limits claim C-0004 \("claim"\): "relative only", page 9, declared by agent-x — note: excludes mean bias/,
    );
    assert.match(
      md,
      /limits claim C-0001 \("BEM predicts thrust"\): "only BEM", declared by agent-x/,
    );
  });

  it("derives a statement per claim from recorded links and checks", async () => {
    await seedStatements();
    const h = await buildHandoff(ledger);
    assert.deepEqual(
      h.statements.map((s) => [s.claimId, s.status]),
      [
        ["C-0001", "statable"],
        ["C-0002", "do_not_state"],
        ["C-0003", "contested"],
        ["C-0004", "do_not_state"],
        ["C-0005", "do_not_state"],
      ],
    );
    const [s1, s2, s3, s4, s5] = h.statements;
    assert.equal(s1?.reason, "confirmed support: L-0001");
    assert.equal(s1?.scope, "scope: steady inflow");
    assert.deepEqual(s1?.support, [
      { link: "L-0001", target: { kind: "source", id: "S-0001" }, page: "1" },
    ]);
    assert.deepEqual(s1?.limitations, [
      {
        link: "L-0002",
        by: "agent-x",
        quote: "only BEM",
        limits: { claimId: "C-0001", claimText: "BEM predicts thrust" },
        confirmed: true,
      },
    ]);
    assert.deepEqual(s1?.counterEvidence, []);
    assert.equal(s2?.reason, "refuted by L-0003; no confirmed supporting link");
    assert.deepEqual(s2?.counterEvidence, ["L-0003"]);
    assert.equal(
      s3?.reason,
      "confirmed support (L-0004) and refuting link(s) L-0005: do not state as supported",
    );
    assert.deepEqual(s3?.counterEvidence, ["L-0005"]);
    assert.equal(s4?.reason, "support not confirmed on current revision: L-0006");
    assert.deepEqual(s4?.support, []);
    assert.equal(s5?.status, "do_not_state");
    assert.equal(s5?.reason, "support not confirmed on current revision: L-0007");

    const md = renderHandoffMarkdown(h);
    const at = md.indexOf("## Statements (derived from recorded links and checks, not a verdict)");
    assert.ok(at >= 0 && at < md.indexOf("## Claims"));
    assert.ok(at > md.indexOf("## Integrity"));
    for (const needle of [
      "**statable**",
      "**do not state**",
      "**contested**",
      "only BEM",
      "page 1",
      "declared by agent-x",
    ])
      assert.ok(md.includes(needle), `markdown has ${needle}`);
    assert.ok(h.limits.some((l) => /statements are derived mechanically/i.test(l)));
  });

  it("marks every claim do_not_state when integrity is not ok", async () => {
    await seedStatements();
    writeFileSync(
      join(root, "claims/C-0001.json"),
      `${JSON.stringify({ schemaVersion: 1, kind: "claim", id: "C-0001", text: "edited by hand" })}\n`,
    );
    const h = await buildHandoff(ledger);
    assert.equal(h.integrity.ok, false);
    assert.equal(h.statements.length, 5);
    for (const s of h.statements) {
      assert.equal(s.status, "do_not_state");
      assert.equal(s.reason, "integrity not ok: resolve drift or conflicts first");
    }
  });

  it("words empty check lines for the claim itself and for the link", async () => {
    await seedStatements();
    const md = renderHandoffMarkdown(await buildHandoff(ledger));
    assert.ok(
      md.includes("- checks on the claim itself: none (support is judged on its links, below)"),
    );
    assert.ok(md.includes("  - checks on this link's current revision: none"));
    assert.ok(!md.includes("checks on current revision: none"));
  });

  it("exports check evidence by status, hashes raw bytes and records the manifest", async () => {
    await seedEvidence();
    const target = `${root}-x`;
    const exp = await ledger.exportReadable(target, { evidenceRoot: `${root}-ev` });
    assert.deepEqual(
      exp.evidence.map((e) => [e.check, e.path, e.status]),
      [
        ["K-01", "rev/a.json", "copied"],
        ["K-02", "rev/b.png", "copied"],
        ["K-03", "rev/missing.json", "absent"],
        ["K-04", "../escape.json", "refused"],
        ["K-05", "/etc/passwd", "refused"],
      ],
    );
    assert.deepEqual(readFileSync(join(target, "evidence/rev/b.png")), PNG);
    assert.equal(readFileSync(join(target, "evidence/rev/a.json"), "utf8"), '{"ok":true}\n');
    assert.equal(exp.evidence[1]?.sha256, bytesSha(PNG));
    const manifest = JSON.parse(readFileSync(join(target, "manifest.json"), "utf8")) as {
      files: Record<string, string>;
      evidence: unknown;
    };
    assert.equal(manifest.files["evidence/rev/b.png"], bytesSha(PNG));
    assert.notEqual(manifest.files["evidence/rev/b.png"], sha256Hex(PNG.toString("utf8")));
    assert.deepEqual(manifest.evidence, exp.evidence);
    assert.ok(exp.problems.some((p) => /absent/.test(p) && p.includes("rev/missing.json")));
    assert.ok(exp.problems.some((p) => /refused/.test(p) && p.includes("../escape.json")));
    assert.ok(exp.problems.some((p) => /refused/.test(p) && p.includes("/etc/passwd")));
    assert.equal(
      exp.problems.filter((p) => /absent|refused/.test(p)).length,
      3,
      "only absent/refused are problems",
    );

    const second = await ledger.exportReadable(`${root}-y`);
    assert.ok(second.evidence.every((e) => e.status === "unresolved"));
    assert.equal(second.evidence.length, 5);
    assert.deepEqual(second.problems, []);
    assert.ok(!existsSync(join(`${root}-y`, "evidence")));
  });

  it("lists evidence pointers and sources in the handoff of an export", async () => {
    await seedEvidence();
    const target = `${root}-x`;
    await ledger.exportReadable(target, { evidenceRoot: `${root}-ev` });
    const h = await buildHandoff(new FileLedger(target));
    const applied = h.claims[0]?.checks ?? [];
    const ev = (p: string) => applied.find((k) => k.evidence?.path === p)?.evidence;
    assert.deepEqual(ev("rev/a.json"), { path: "rev/a.json", included: true });
    assert.deepEqual(ev("rev/missing.json"), { path: "rev/missing.json", included: false });
    assert.equal(ev("../escape.json")?.included, false);
    assert.equal(ev("/etc/passwd")?.included, false);
    assert.deepEqual(h.sources, [
      { id: "S-0001", title: "T", doi: "10.1/x", assets: [`asset:sha256:${"9".repeat(64)}`] },
    ]);
    const md = renderHandoffMarkdown(h);
    assert.ok(md.includes("## Sources (files not included; obtain by DOI and verify the hash)"));
    assert.ok(md.includes("doi 10.1/x"));
    assert.ok(md.includes("included in this record"));
    assert.ok(md.includes("not included in this record"));
  });
});
