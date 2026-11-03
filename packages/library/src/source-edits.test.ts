import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  admitImport,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  recordSourceEdit,
  SOURCE_EDIT_DIRECTORY,
  sourceEditHistory,
  sourceFieldsInForce,
  typedBySourceEdits,
  validateSourceEditRecord,
  workKindOfEntryType,
} from "./index.js";

const ts = "2026-11-02T10:00:00Z";
const actor = { id: "human:test" };

async function library(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "source-edits-"));
  const ingested = ingestBibtex(
    `@article{a, title={Original title}, author={Lovelace, Ada and Hopper, Grace}, year={2019}, journal={Journal of Meshes}, doi={10.1234/abc}, keywords={meshes}}`,
  );
  const admitted = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor,
    ts,
  });
  assert.equal(admitted.accepted, true);
  return root;
}

test("an edit is folded over the records and the originals are never rewritten", async () => {
  const root = await library();
  try {
    const sourceFile = join(root, "library", "sources", "S-0001.json");
    const original = readFileSync(sourceFile, "utf8");
    const written = await recordSourceEdit(root, {
      sourceId: "S-0001",
      actor,
      ts,
      changes: [
        { field: "title", from: "Original title", to: "Edited title" },
        {
          field: "authors",
          from: ["Ada Lovelace", "Grace Hopper"],
          to: ["Grace Hopper", "Alan Turing"],
        },
        { field: "year", from: "2019", to: null },
        { field: "doi", from: "10.1234/abc", to: "10.2345/xyz" },
      ],
    });
    assert.equal(written.accepted, true, JSON.stringify(written.problems));
    assert.equal(written.editId, "SE-0001");
    const { state } = loadCatalogState(root);
    const fields = sourceFieldsInForce(state, "S-0001");
    assert.equal(fields.title, "Edited title");
    assert.equal(fields.year, undefined);
    assert.equal(fields.doi, "10.2345/xyz");
    assert.deepEqual(fields.authors, ["Grace Hopper", "Alan Turing"]);
    // Grace Hopper keeps her own author record: nobody is merged on a name.
    const hopper = state.authors.filter((a) => a.displayName === "Grace Hopper");
    assert.equal(hopper.length, 1);
    assert.equal(hopper[0]?.id.startsWith("P-"), true, "the imported author record is reused");
    assert.equal(readFileSync(sourceFile, "utf8"), original);
    assert.equal(state.sourceEdits.length, 1);
    assert.deepEqual(typedBySourceEdits(state.sourceEdits, "S-0001")?.fields, [
      "authors",
      "doi",
      "title",
      "year",
    ]);
    assert.equal(typedBySourceEdits(state.sourceEdits, "S-0002"), undefined);
    const second = await recordSourceEdit(root, {
      sourceId: "S-0001",
      actor,
      ts: "2026-11-02T11:00:00Z",
      changes: [{ field: "title", from: "Edited title", to: "Original title" }],
    });
    assert.equal(second.editId, "SE-0002");
    const after = loadCatalogState(root).state;
    assert.equal(sourceFieldsInForce(after, "S-0001").title, "Original title");
    assert.equal(sourceEditHistory(after.sourceEdits, "S-0001").length, 5);
    assert.ok(!typedBySourceEdits(after.sourceEdits, "S-0001")?.fields.includes("title"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unreadable or malformed edit record is reported, not applied", async () => {
  const root = await library();
  try {
    const refused = await recordSourceEdit(root, {
      sourceId: "S-0001",
      actor: { id: "" },
      ts,
      changes: [],
    });
    assert.equal(refused.accepted, false);
    assert.deepEqual(validateSourceEditRecord({ recordVersion: 1 }).length > 0, true);
    const bad = {
      recordVersion: 1,
      id: "SE-0001",
      sourceId: "S-0001",
      actor,
      ts,
      by: "person",
      changes: [{ field: "nope", from: null, to: "x" }],
    } satisfies Record<string, unknown>;
    assert.match(JSON.stringify(validateSourceEditRecord(bad)), /unknown field/);
    assert.equal(loadCatalogState(root).state.sourceEdits.length, 0);
    assert.ok(SOURCE_EDIT_DIRECTORY.endsWith("source-edits"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an entry type maps to a work kind", () => {
  assert.equal(workKindOfEntryType("article-journal"), "article");
  assert.equal(workKindOfEntryType("inproceedings"), "chapter");
  assert.equal(workKindOfEntryType("Book"), "book");
  assert.equal(workKindOfEntryType("whatever"), "other");
});
