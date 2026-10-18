import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type FileChange, FileLedger, revisionHash, sha256Hex } from "@gentle-science/ledger";
import { checkManuscript, type DocumentSchema, validateDocumentSchema } from "./index.js";

const schema: DocumentSchema = {
  kind: "preprint",
  sections: ["abstract", "results", "discussion"],
  rules: {
    results: { valuesTraceTo: ["run", "artifact"] },
    discussion: { claimsRequireSupport: true, claimsRequireChecks: true },
  },
};

function entity(dir: string, kind: string, id: string, extra: Record<string, unknown>) {
  const c: Record<string, unknown> = { schemaVersion: 1, kind, id, ...extra };
  c.canonicalHash = revisionHash(c);
  return { path: `${dir}/${id}.json`, bytes: `${JSON.stringify(c, null, 2)}\n`, kind, id };
}
let root: string;
let ledger: FileLedger;
let n = 0;
async function commit(items: ReturnType<typeof entity>[]) {
  const tx = `tx-${++n}`;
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
      ts: "2026-10-18T12:00:00Z",
      author: { id: "a" },
      baseRevisions: [],
      changes,
      canonicalization: "canonical-json.v1",
      eventId: `ev-${tx}`,
    },
    event: {
      schemaVersion: 1,
      id: `ev-${tx}`,
      ts: "2026-10-18T12:00:01Z",
      type: "derivation",
      activity: { kind: "synthesis", instrument: "t@0.1.0", capabilityVersion: "0.1.0" },
      used: [],
      generated: items.map((e) => ({ kind: e.kind, id: e.id })),
      agent: { id: "a" },
      outcome: "success",
    },
    contents: Object.fromEntries(items.map((e) => [e.path, e.bytes])),
  });
  assert.ok(r.accepted, r.problems.join(";"));
}
const link = (id: string, claimId: string, relation: string) =>
  entity("evidence-links", "evidence-link", id, {
    claimId,
    relation,
    target: { kind: "source", id: "S-0001" },
    locator: {
      asset: `asset:sha256:${"9".repeat(64)}`,
      selectors: [{ type: "TextQuoteSelector", exact: "x", prefix: "", suffix: "" }],
    },
  });

beforeEach(async () => {
  root = join(tmpdir(), `m6c-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
  await commit([
    entity("runs", "run", "R-0001", { result: { mean: 4.25 } }),
    entity("claims", "claim", "C-0001", { text: "X raises Y", questionIds: [] }),
    entity("claims", "claim", "C-0002", { text: "bare", questionIds: [] }),
    link("L-1", "C-0001", "supports"),
  ]);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const doc = (results: string, discussion: string) =>
  `# T\n\n## Abstract\nShort.\n\n## Results\n${results}\n\n## Discussion\n${discussion}\n`;

describe("document schema", () => {
  it("validates its own shape", () => {
    assert.deepEqual(validateDocumentSchema(schema), []);
    assert.ok(validateDocumentSchema({ kind: "x", sections: [], rules: { nope: {} } }).length >= 2);
  });

  it("reports missing and unexpected sections", async () => {
    const r = await checkManuscript(ledger, "## Abstract\na\n\n## Extras\nb\n", schema);
    const codes = r.findings.map((f) => `${f.section ?? ""}:${f.code}`).sort();
    assert.deepEqual(
      codes,
      [":section_missing", ":section_missing", "extras:section_unexpected"]
        .sort()
        .map((c) => c) as string[],
    );
    assert.equal(r.ok, false);
  });

  it("rejects, in a section that demands traced values, a value bound to the wrong kind", async () => {
    const r = await checkManuscript(
      ledger,
      doc("Mean {{value:C-0001#text}}.", "{{claim:C-0001}}"),
      schema,
    );
    assert.ok(r.findings.some((f) => f.section === "results" && f.code === "value_untraced_kind"));
  });

  it("flags bare numbers in a traced section as advisory only", async () => {
    const r = await checkManuscript(
      ledger,
      doc("Mean {{value:R-0001#result.mean}}, n = 12.", "{{claim:C-0001}}"),
      schema,
    );
    assert.ok(r.advisories.some((a) => a.section === "results" && a.code === "bare_number"));
    assert.ok(!r.findings.some((f) => f.section === "results"));
  });

  it("does not flag ids, cross-references or years as typed numbers", async () => {
    const r = await checkManuscript(
      ledger,
      doc("From run R-0001 in Table 1, 2019: {{value:R-0001#result.mean}}.", "{{claim:C-0001}}"),
      schema,
    );
    assert.deepEqual(r.advisories, []);
  });

  it("does not mistake the rendered value for a typed number", async () => {
    const r = await checkManuscript(
      ledger,
      doc("Mean {{value:R-0001#result.mean}} for NREL 5-MW.", "{{claim:C-0001}}"),
      schema,
    );
    assert.deepEqual(r.advisories, []);
  });

  it("requires claims in a guarded section to have support and a current check", async () => {
    const r = await checkManuscript(
      ledger,
      doc("Mean {{value:R-0001#result.mean}}.", "{{claim:C-0001}} {{claim:C-0002}}"),
      schema,
    );
    const d = r.findings
      .filter((f) => f.section === "discussion")
      .map((f) => `${f.code}:${f.subject}`)
      .sort();
    assert.deepEqual(d, [
      "claim_unchecked:C-0001",
      "claim_unchecked:C-0002",
      "claim_unsupported:C-0002",
    ]);
  });

  it("reports a claim whose semantic check failed, even though it counts as checked", async () => {
    const c = entity("claims", "claim", "C-0003", { text: "Q holds", questionIds: [] });
    const l = link("L-3", "C-0003", "supports");
    await commit([c, l]);
    const rev = (e: ReturnType<typeof entity>) => ({
      kind: e.kind,
      id: e.id,
      revision: sha256Hex(e.bytes),
    });
    await commit([
      {
        path: "checks/CHK-1.json",
        kind: "check",
        id: "CHK-1",
        bytes: `${JSON.stringify({
          kind: "check",
          id: "CHK-1",
          dimension: "semantic-support",
          subject: rev(l),
          inputs: [rev(c)],
          procedure: { id: "p", version: "1" },
          performedBy: { id: "judge", exposure: "blind" },
          outcome: "fail",
          reason: "passage does not support the claim",
          limitations: [],
        })}\n`,
      },
    ]);
    const r = await checkManuscript(ledger, doc("", "{{claim:C-0003}}"), schema);
    const d = r.findings
      .filter((f) => f.section === "discussion")
      .map((f) => `${f.code}:${f.subject}`);
    assert.deepEqual(d, ["claim_check_failed:C-0003"]);
  });

  it("carries render problems through as findings", async () => {
    const r = await checkManuscript(ledger, doc("{{value:R-9999#x}}", ""), schema);
    assert.ok(r.findings.some((f) => f.section === "results" && f.code === "entity_unknown"));
  });
});
