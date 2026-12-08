import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type FileChange, FileLedger, revisionHash, sha256Hex } from "@kinquiria/ledger";
import { admittedValues, proposeUpdates, renderManuscript, resolveValue } from "./index.js";

function entity(dir: string, kind: string, id: string, extra: Record<string, unknown>) {
  const content: Record<string, unknown> = { schemaVersion: 1, kind, id, ...extra };
  content.canonicalHash = revisionHash(content);
  return { path: `${dir}/${id}.json`, bytes: `${JSON.stringify(content, null, 2)}\n`, kind, id };
}
const run = (id: string, mean: number) =>
  entity("runs", "run", id, { result: { mean, n: 12, label: "fit" }, nested: { a: [1] } });
const claim = (id: string, text: string) =>
  entity("claims", "claim", id, { text, questionIds: ["Q-0001"] });
const link = (id: string, claimId: string, relation: string, qualifier?: string) =>
  entity("evidence-links", "evidence-link", id, {
    claimId,
    relation,
    ...(qualifier ? { qualifier: { value: qualifier, by: "tester" } } : {}),
    target: { kind: "source", id: "S-0001" },
    locator: {
      asset: `asset:sha256:${"9".repeat(64)}`,
      selectors: [{ type: "TextQuoteSelector", exact: "x", prefix: "", suffix: "" }],
    },
  });

const check = (
  id: string,
  dimension: string,
  subject: ReturnType<typeof entity>,
  input: ReturnType<typeof entity>,
  outcome: string,
) => ({
  path: `checks/${id}.json`,
  kind: "check",
  id,
  bytes: `${JSON.stringify({
    kind: "check",
    id,
    dimension,
    subject: { kind: subject.kind, id: subject.id, revision: sha256Hex(subject.bytes) },
    inputs: [{ kind: input.kind, id: input.id, revision: sha256Hex(input.bytes) }],
    procedure: { id: "p", version: "1" },
    performedBy: { id: "judge", exposure: "blind" },
    outcome,
    reason: "r",
    limitations: [],
  })}\n`,
});
function librarySource(id: string) {
  const dir = join(root, "library/sources");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${id}.json`),
    JSON.stringify({
      recordVersion: "library-record.v1",
      id,
      title: "T",
      externalIds: [],
      keywordLabels: [],
      collectionIds: [],
      provenance: { importId: "I", origin: "t" },
    }),
  );
}

let root: string;
let ledger: FileLedger;
let n = 0;
beforeEach(() => {
  root = join(tmpdir(), `m6-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function commit(items: ReturnType<typeof entity>[], replace = false) {
  const tx = `tx-${++n}`;
  const changes: FileChange[] = items.map((e) => ({
    path: e.path,
    operation: replace ? "replace" : "create",
    ...(replace ? { baseByteHash: sha256Hex(readFileSync(join(root, e.path), "utf8")) } : {}),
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
  assert.ok(r.accepted, JSON.stringify(r.problems));
}

describe("value placeholders", () => {
  it("substitutes a scalar from the admitted entity and records the revision it came from", async () => {
    await commit([run("R-0001", 4.25)]);
    const r = await renderManuscript(
      ledger,
      "Mean was {{value:R-0001#result.mean}} (n={{value:R-0001#result.n}}).",
    );
    assert.equal(r.ok, true);
    assert.equal(r.output, "Mean was 4.25 (n=12).");
    assert.equal(r.bindings.length, 2);
    assert.equal(r.bindings[0]?.entity.id, "R-0001");
    assert.match(r.bindings[0]?.canonicalHash ?? "", /^sha256:|^[0-9a-f]{16,}/);
  });

  it("fails closed: leaves the placeholder visible and reports why, never guessing a value", async () => {
    await commit([run("R-0001", 4.25)]);
    const r = await renderManuscript(
      ledger,
      "{{value:R-9999#result.mean}} {{value:R-0001#result.nope}} {{value:R-0001#nested.a}} {{value:R-0001#result}} {{value:bad}}",
    );
    assert.equal(r.ok, false);
    assert.equal(
      r.output,
      "{{value:R-9999#result.mean}} {{value:R-0001#result.nope}} {{value:R-0001#nested.a}} {{value:R-0001#result}} {{value:bad}}",
    );
    assert.deepEqual(
      r.problems.map((p) => p.code),
      ["entity_unknown", "field_missing", "not_scalar", "not_scalar", "malformed"],
    );
    assert.equal(r.bindings.length, 0);
  });

  it("refuses a value whose file drifted from its admitted revision", async () => {
    await commit([run("R-0001", 4.25)]);
    const tampered = run("R-0001", 99);
    writeFileSync(join(root, tampered.path), tampered.bytes);
    const r = await renderManuscript(ledger, "{{value:R-0001#result.mean}}");
    assert.equal(r.ok, false);
    assert.equal(r.problems[0]?.code, "entity_drifted");
    assert.ok(!r.output.includes("99"));
  });
});

describe("resolveValue, the one rule every use of a value follows", () => {
  it("returns the scalar with the entity and the revision it came from", async () => {
    await commit([run("R-0001", 4.25)]);
    const snapshot = await admittedValues(root);
    assert.ok(snapshot);
    const r = resolveValue(snapshot, "R-0001", "result.mean");
    assert.ok(r.ok);
    assert.deepEqual([r.value, r.entity], [4.25, { kind: "run", id: "R-0001" }]);
    const text = resolveValue(snapshot, "R-0001", "result.label");
    assert.ok(text.ok && text.value === "fit");
  });

  it("says why, by code, for an unknown entity, a missing field, a field that is not a scalar and drifted bytes", async () => {
    await commit([run("R-0001", 4.25)]);
    const snapshot = await admittedValues(root);
    assert.ok(snapshot);
    const code = (id: string, field: string) => {
      const r = resolveValue(snapshot, id, field);
      return r.ok ? "ok" : r.code;
    };
    assert.equal(code("R-9999", "result.mean"), "entity_unknown");
    assert.equal(code("R-0001", "result.nope"), "field_missing");
    assert.equal(code("R-0001", "nested.a"), "not_scalar");
    assert.equal(code("R-0001", "result"), "not_scalar");
    const tampered = run("R-0001", 99);
    writeFileSync(join(root, tampered.path), tampered.bytes);
    const after = await admittedValues(root);
    assert.ok(after);
    // The live bytes are compared with the admitted revision at each resolution, whatever the snapshot said.
    assert.equal(code("R-0001", "result.mean"), "entity_drifted");
    const r = resolveValue(after, "R-0001", "result.mean");
    assert.ok(!r.ok && r.code === "entity_drifted");
  });

  it("opens no ledger where there is none, and creates nothing there", async () => {
    const empty = join(root, "elsewhere");
    mkdirSync(empty, { recursive: true });
    assert.equal(await admittedValues(empty), undefined);
    assert.equal(existsSync(join(empty, "ledger")), false);
  });
});

describe("claim placeholders", () => {
  it("renders the claim text and discloses contesting evidence inline and in the report", async () => {
    await commit([
      claim("C-0001", "X raises Y"),
      claim("C-0002", "Z is stable"),
      link("L-1", "C-0001", "supports"),
      link("L-2", "C-0001", "refutes"),
      link("L-3", "C-0002", "supports"),
    ]);
    const r = await renderManuscript(ledger, "A: {{claim:C-0001}} B: {{claim:C-0002}}");
    assert.match(r.output, /A: X raises Y \[contested: 1 refuting link\]/);
    assert.match(r.output, /B: Z is stable(?! \[)/);
    const c1 = r.claims.find((c) => c.id === "C-0001");
    assert.deepEqual([c1?.supports, c1?.refutes, c1?.contested], [1, 1, true]);
    assert.equal(r.claims.find((c) => c.id === "C-0002")?.contested, false);
  });

  it("discloses mentioning evidence inline and keeps its quote in the report", async () => {
    await commit([
      claim("C-0003", "W holds"),
      link("L-5", "C-0003", "supports"),
      link("L-6", "C-0003", "mentions"),
    ]);
    const r = await renderManuscript(ledger, "{{claim:C-0003}}");
    assert.match(r.output, /W holds \[context: 1 mentioning link\]/);
    assert.deepEqual(r.claims[0]?.context, ["x"]);
  });

  it("shows a declared limitation as a limitation, undeclared mentions stay context", async () => {
    await commit([
      claim("C-0005", "U holds"),
      link("L-7", "C-0005", "mentions", "limits"),
      link("L-8", "C-0005", "mentions"),
    ]);
    const r = await renderManuscript(ledger, "{{claim:C-0005}}");
    assert.match(
      r.output,
      /U holds \[limitation: 1 declared by tester\] \[context: 1 mentioning link\]/,
    );
    assert.equal(r.claims[0]?.limitations, 1);
    assert.equal(r.claims[0]?.mentions, 2);
  });

  it("does not let a qualifier turn a support or refutation into a limitation", async () => {
    await commit([claim("C-0006", "T holds"), link("L-9", "C-0006", "supports", "limits")]);
    const r = await renderManuscript(ledger, "{{claim:C-0006}}");
    assert.ok(!r.output.includes("limitation"));
    assert.equal(r.claims[0]?.limitations, 0);
  });

  it("attributes a claim to its source when asked, and records the citation", async () => {
    await commit([claim("C-0004", "V is true")]);
    const dir = join(root, "library/sources");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "S-0001.json"),
      JSON.stringify({
        recordVersion: "library-record.v1",
        id: "S-0001",
        title: "T",
        externalIds: [],
        keywordLabels: [],
        collectionIds: [],
        provenance: { importId: "I", origin: "t" },
      }),
    );
    const r = await renderManuscript(ledger, "{{claim:C-0004@S-0001}} {{claim:C-0004@S-9999}}", {
      libraryRoot: root,
    });
    assert.match(r.output, /^As stated in \[@S-0001\]: V is true /);
    assert.deepEqual(r.citations, ["S-0001"]);
    assert.deepEqual(
      r.problems.map((p) => p.code),
      ["source_unknown"],
    );
    assert.match(r.output, /\{\{claim:C-0004@S-9999\}\}$/);
  });

  it("reports a claim as unchecked rather than implying support when no check is recorded", async () => {
    await commit([claim("C-0002", "Z is stable"), link("L-3", "C-0002", "supports")]);
    const r = await renderManuscript(ledger, "{{claim:C-0002}}");
    assert.deepEqual(r.claims[0]?.checks, []);
    assert.equal(r.claims[0]?.checked, false);
  });

  it("counts a semantic-support check on the claim's link, never a locator check", async () => {
    const c = claim("C-0005", "W holds");
    const l = link("L-5", "C-0005", "supports");
    await commit([c, l]);
    await commit([check("CHK-1", "locator-validity", l, c, "pass")]);
    const before = await renderManuscript(ledger, "{{claim:C-0005}}");
    assert.equal(before.claims[0]?.checked, false);
    await commit([check("CHK-2", "semantic-support", l, c, "pass")]);
    const after = await renderManuscript(ledger, "{{claim:C-0005}}");
    assert.deepEqual(after.claims[0]?.checks, [{ dimension: "semantic-support", outcome: "pass" }]);
    assert.equal(after.claims[0]?.checked, true);
  });

  it("refuses to attribute a claim to a source that refutes it", async () => {
    await commit([claim("C-0006", "P is justified"), link("L-6", "C-0006", "refutes")]);
    librarySource("S-0001");
    const t = "{{claim:C-0006@S-0001}}";
    const r = await renderManuscript(ledger, t, { libraryRoot: root });
    assert.deepEqual(
      r.problems.map((p) => p.code),
      ["attribution_refuted"],
    );
    assert.equal(r.output, t);
    assert.deepEqual(r.citations, []);
  });
});

describe("ledger change proposes a diff, never a silent edit", () => {
  it("lists bindings whose entity revision moved, with old and new value", async () => {
    await commit([run("R-0001", 4.25)]);
    const t = "{{value:R-0001#result.mean}}";
    const before = await renderManuscript(ledger, t);
    await commit([run("R-0001", 5.5)], true);
    const after = await renderManuscript(ledger, t);
    const u = proposeUpdates(before.bindings, after.bindings);
    assert.equal(u.length, 1);
    assert.deepEqual([u[0]?.before, u[0]?.after], [4.25, 5.5]);
    assert.equal(before.output, "4.25");
    assert.deepEqual(proposeUpdates(after.bindings, after.bindings), []);
  });
});
