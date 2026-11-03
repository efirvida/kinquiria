import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  KEYWORD_ASSERTIONS_FILE,
  listKeywordAssertions,
  recordInferredKeyword,
  recordManualKeyword,
} from "./keyword-assertions.js";

const ts = "2026-10-30T10:00:00.000Z";
function fixture(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), "keyword-assertions-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("nothing is asserted until something writes", (t) => {
  assert.deepEqual(listKeywordAssertions(fixture(t)), []);
});

test("a manual keyword is an attributed, append-only line with its normal form", async (t) => {
  const root = fixture(t);
  const written = await recordManualKeyword(root, {
    label: "  Scarf Repairs ",
    refs: ["thesis:S-0002", "thesis:S-0001", "thesis:S-0002"],
    by: "human:ed",
    ts,
  });
  assert.equal(written.origin, "manual");
  assert.equal(written.label, "Scarf Repairs");
  assert.equal(written.form, "scarf repair");
  assert.deepEqual(written.refs, ["thesis:S-0001", "thesis:S-0002"]);
  assert.equal(written.by, "human:ed");
  assert.equal(written.ts, ts);
  assert.deepEqual(listKeywordAssertions(root), [written]);
  const lines = readFileSync(join(root, KEYWORD_ASSERTIONS_FILE), "utf8").trim().split("\n");
  assert.equal(lines.length, 1);
});

test("a manual keyword needs a person and may have no documents", async (t) => {
  const root = fixture(t);
  await assert.rejects(recordManualKeyword(root, { label: "x", refs: [], by: " ", ts }), /by/);
  await assert.rejects(recordManualKeyword(root, { label: " - ", refs: [], by: "p", ts }), /label/);
  await assert.rejects(
    recordManualKeyword(root, { label: "x".repeat(121), refs: [], by: "p", ts }),
    /label/,
  );
  const empty = await recordManualKeyword(root, { label: "Damage", refs: [], by: "p", ts });
  assert.deepEqual(empty.refs, []);
});

test("the store refuses a second assertion of a normal form already asserted", async (t) => {
  const root = fixture(t);
  await recordManualKeyword(root, { label: "Scarf repair", refs: [], by: "p", ts });
  await assert.rejects(
    recordManualKeyword(root, { label: "scarf-repairs", refs: [], by: "p", ts }),
    /already/,
  );
  assert.equal(listKeywordAssertions(root).length, 1);
});

test("an inferred keyword records who proposed it, who accepted it and how", async (t) => {
  const root = fixture(t);
  const inferred = await recordInferredKeyword(root, {
    label: "damage accumulation",
    refs: ["thesis:S-0001"],
    proposedBy: "agent:keywords",
    procedure: "procedure:abstract-keywords",
    model: "model-x",
    exposure: "abstract",
    acceptedBy: "human:ed",
    ts,
  });
  assert.equal(inferred.origin, "inferred");
  assert.equal(inferred.by, "human:ed");
  assert.equal(inferred.proposedBy, "agent:keywords");
  assert.equal(inferred.exposure, "abstract");
  await assert.rejects(
    recordInferredKeyword(root, {
      label: "fatigue",
      refs: [],
      proposedBy: "agent",
      procedure: "p",
      acceptedBy: "",
      ts,
    }),
    /acceptedBy/,
  );
  await assert.rejects(
    recordInferredKeyword(root, {
      label: "fatigue",
      refs: [],
      proposedBy: "agent",
      acceptedBy: "human:ed",
      ts,
    }),
    /procedure or a model/,
  );
});
