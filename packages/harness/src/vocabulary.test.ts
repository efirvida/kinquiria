import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bindForms, conceptOfForm, listConcepts, renameConcept, unbindForm } from "./vocabulary.js";

const ts = "2026-01-01T00:00:00Z";
const by = "human:ada";
function fixture(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), "vocabulary-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("two printed spellings become one concept, kept in a plain file with who approved it", async (t) => {
  const root = fixture(t);
  assert.deepEqual(listConcepts(root), []);
  const outcome = await bindForms(root, {
    preferredLabel: "IEA 15 MW reference turbine",
    forms: ["iea 15 mw reference turbine", "iea 15 mw reference wind turbine"],
    approvedBy: by,
    ts,
  });
  assert.equal(outcome.created, true);
  const [concept] = listConcepts(root);
  assert.equal(concept?.preferredLabel, "IEA 15 MW reference turbine");
  assert.deepEqual(concept?.forms, [
    "iea 15 mw reference turbine",
    "iea 15 mw reference wind turbine",
  ]);
  assert.equal(concept?.history[0]?.approvedBy, by);
  assert.equal(conceptOfForm(root, "iea 15 mw reference wind turbine")?.id, concept?.id);
  assert.match(readFileSync(join(root, "vocabulary/concepts.jsonl"), "utf8"), /concept\.bound/);
});

test("a binding needs a named person, a label and at least two forms", async (t) => {
  const root = fixture(t);
  const base = { preferredLabel: "x", forms: ["a", "b"], approvedBy: by, ts };
  await assert.rejects(bindForms(root, { ...base, approvedBy: " " }), /approvedBy/);
  await assert.rejects(bindForms(root, { ...base, preferredLabel: "" }), /preferredLabel/);
  await assert.rejects(bindForms(root, { ...base, forms: ["a", "a"] }), /at least two/);
});

test("binding again with the same forms is a replay; a new form extends the concept", async (t) => {
  const root = fixture(t);
  const first = await bindForms(root, {
    preferredLabel: "FEM",
    forms: ["fem", "finite element method"],
    approvedBy: by,
    ts,
  });
  const replay = await bindForms(root, {
    preferredLabel: "FEM",
    forms: ["finite element method", "fem"],
    approvedBy: by,
    ts,
  });
  assert.equal(replay.replay, true);
  assert.equal(replay.conceptId, first.conceptId);
  const extended = await bindForms(root, { forms: ["fem", "finite elements"], approvedBy: by, ts });
  assert.equal(extended.conceptId, first.conceptId);
  assert.deepEqual(listConcepts(root)[0]?.forms, [
    "fem",
    "finite element method",
    "finite elements",
  ]);
});

test("forms of two concepts are merged only when the person says which concept stays", async (t) => {
  const root = fixture(t);
  const a = await bindForms(root, { preferredLabel: "A", forms: ["a1", "a2"], approvedBy: by, ts });
  const b = await bindForms(root, { preferredLabel: "B", forms: ["b1", "b2"], approvedBy: by, ts });
  await assert.rejects(
    bindForms(root, { forms: ["a1", "b1"], approvedBy: by, ts }),
    /several concepts/,
  );
  await bindForms(root, { forms: ["a1", "b1"], conceptId: b.conceptId, approvedBy: by, ts });
  const concepts = listConcepts(root);
  assert.equal(concepts.length, 1);
  assert.equal(concepts[0]?.id, b.conceptId);
  assert.deepEqual(concepts[0]?.forms, ["a1", "a2", "b1", "b2"]);
  assert.ok(a.conceptId !== b.conceptId);
  assert.ok(concepts[0]?.history.some((e) => e.type === "concept.merged"));
});

test("splitting takes a form out; a concept left with one form is dissolved; history is never rewritten", async (t) => {
  const root = fixture(t);
  const c = await bindForms(root, {
    preferredLabel: "C",
    forms: ["c1", "c2", "c3"],
    approvedBy: by,
    ts,
  });
  await unbindForm(root, { conceptId: c.conceptId, form: "c3", approvedBy: by, ts });
  assert.deepEqual(listConcepts(root)[0]?.forms, ["c1", "c2"]);
  assert.equal(conceptOfForm(root, "c3"), undefined);
  await unbindForm(root, { conceptId: c.conceptId, form: "c2", approvedBy: by, ts });
  assert.deepEqual(listConcepts(root), []);
  const lines = readFileSync(join(root, "vocabulary/concepts.jsonl"), "utf8").trim().split("\n");
  assert.equal(lines.length, 3);
});

test("renaming keeps the forms and records the old label", async (t) => {
  const root = fixture(t);
  const c = await bindForms(root, {
    preferredLabel: "old",
    forms: ["x1", "x2"],
    approvedBy: by,
    ts,
  });
  await renameConcept(root, { conceptId: c.conceptId, preferredLabel: "new", approvedBy: by, ts });
  const [concept] = listConcepts(root);
  assert.equal(concept?.preferredLabel, "new");
  assert.deepEqual(
    concept?.history.map((e) => e.type),
    ["concept.bound", "concept.renamed"],
  );
});
