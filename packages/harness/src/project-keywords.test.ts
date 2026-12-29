import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { personActorId } from "@kinquiria/core/person";
import {
  addProjectKeywords,
  isRecognised,
  listProjectKeywords,
  projectKeywordKey,
} from "./project-keywords.js";

const ts = "2026-01-01T00:00:00Z";
function fixture(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), "project-keywords-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
test("identity only folds compatibility characters, case and whitespace", () => {
  assert.equal(projectKeywordKey("  Ｆatigue\t Models  "), "fatigue models");
  assert.equal(projectKeywordKey("Fatigue"), projectKeywordKey("fatigue "));
  for (const [a, b] of [
    ["C++", "C"],
    ["café", "cafe"],
    ["models", "model"],
    ["C#", "C"],
    ["a-b", "a b"],
    ["test2", "test"],
  ])
    assert.notEqual(projectKeywordKey(defined(a)), projectKeywordKey(defined(b)));
});
test("first spelling and attribution win; repeats merge unique provenance", async (t) => {
  const root = fixture(t);
  assert.deepEqual(listProjectKeywords(root), []);
  const first = await addProjectKeywords(
    root,
    [{ label: " Fatigue ", from: { library: "thesis", sourceId: "S-0001" } }],
    "person",
    ts,
  );
  assert.equal(first.added, 1);
  assert.equal(first.existing, 0);
  const repeat = await addProjectKeywords(
    root,
    [
      { label: "fatigue", from: { workKey: "doi:example" } },
      { label: "FATIGUE", from: { workKey: "doi:example" } },
    ],
    "agent",
    "later",
  );
  assert.equal(repeat.added, 0);
  assert.equal(repeat.existing, 2);
  assert.deepEqual(listProjectKeywords(root), [
    {
      id: "K-0001",
      label: "Fatigue",
      key: "fatigue",
      addedBy: "person",
      actor: personActorId(),
      ts,
      from: [{ library: "thesis", sourceId: "S-0001" }, { workKey: "doi:example" }],
    },
  ]);
  assert.equal(isRecognised(root, " FATIGUE "), true);
  assert.equal(isRecognised(root, "fatigues"), false);
});
test("concurrent additions retain every entry and monotonic unique ids", async (t) => {
  const root = fixture(t);
  await Promise.all(
    Array.from({ length: 20 }, (_, n) =>
      addProjectKeywords(root, [{ label: `label ${n}` }], "person", ts),
    ),
  );
  const entries = listProjectKeywords(root);
  assert.equal(entries.length, 20);
  assert.deepEqual(
    entries.map((entry) => entry.id),
    Array.from({ length: 20 }, (_, n) => `K-${String(n + 1).padStart(4, "0")}`),
  );
});
test("rejects invalid batches atomically without consuming ids", async (t) => {
  const root = fixture(t);
  for (const label of ["", " \t ", "x".repeat(121)]) {
    await assert.rejects(
      addProjectKeywords(root, [{ label: "valid" }, { label }], "person", ts),
      /label/,
    );
    assert.deepEqual(listProjectKeywords(root), []);
  }
  await addProjectKeywords(root, [{ label: "x".repeat(120) }], "person", ts);
  assert.equal(listProjectKeywords(root)[0]?.id, "K-0001");
});
test("refuses symlink paths rather than reading or writing outside the workspace", async (t) => {
  const root = fixture(t);
  const outside = fixture(t);
  symlinkSync(outside, layoutPath(root, "applicationFolder"));
  assert.throws(() => listProjectKeywords(root), /symlink/);
  await assert.rejects(addProjectKeywords(root, [{ label: "fatigue" }], "person", ts), /symlink/);
  assert.deepEqual(listProjectKeywords(outside), []);
});

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}
