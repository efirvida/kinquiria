import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import {
  changeSelection,
  listSelection,
  type SelectionRef,
  selectionKey,
  touchedSelection,
} from "./project-selection.js";

const ts = "2026-10-30T10:00:00Z";
const kw = (id: string, libraryId = "thesis"): SelectionRef => ({ libraryId, kind: "keyword", id });
function workspace(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), "selection-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const lines = (dir: string) =>
  readFileSync(layoutPath(dir, "selection", "selection.jsonl"), "utf8")
    .trim()
    .split("\n");

test("the selection is an append-only log; the current set is its fold", async (t) => {
  const dir = workspace(t);
  assert.deepEqual(listSelection(dir), []);
  const first = await changeSelection(
    dir,
    [kw("fatigue"), { libraryId: "thesis", kind: "term", id: "C-0001" } satisfies SelectionRef].map(
      (ref) => ({ op: "add" as const, ref }),
    ),
    "person",
    ts,
  );
  assert.equal(first.changed.length, 2);
  const again = await changeSelection(dir, [{ op: "add", ref: kw("fatigue") }], "person", ts);
  assert.deepEqual(again, { changed: [], unchanged: [kw("fatigue")] });
  assert.deepEqual(
    listSelection(dir).map((i) => `${i.libraryId}/${i.kind}/${i.id}`),
    ["thesis/keyword/fatigue", "thesis/term/C-0001"],
  );
  await changeSelection(dir, [{ op: "remove", ref: kw("fatigue") }], "person", ts);
  assert.equal(listSelection(dir).length, 1);
  await changeSelection(dir, [{ op: "add", ref: kw("fatigue") }], "agent", "2026-10-30T11:00:00Z");
  const back = listSelection(dir).find((i) => i.id === "fatigue");
  assert.equal(back?.addedBy, "agent");
  assert.equal(back?.ts, "2026-10-30T11:00:00Z");
  // Removal is a new line, never an edit: 2 adds, 1 remove, 1 add.
  assert.equal(lines(dir).length, 4);
});

test("the same keyword in two libraries is two items", async (t) => {
  const dir = workspace(t);
  await changeSelection(
    dir,
    [
      { op: "add", ref: kw("fatigue", "a") },
      { op: "add", ref: kw("fatigue", "b") },
    ],
    "person",
    ts,
  );
  assert.equal(listSelection(dir).length, 2);
});

test("two writers at once lose nothing", async (t) => {
  const dir = workspace(t);
  await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      changeSelection(dir, [{ op: "add", ref: kw(`k${i}`) }], "person", ts),
    ),
  );
  assert.equal(listSelection(dir).length, 8);
});

test("a removed item is still remembered as touched, so older choices do not bring it back", async (t) => {
  const dir = workspace(t);
  await changeSelection(dir, [{ op: "add", ref: kw("fatigue") }], "person", ts);
  await changeSelection(dir, [{ op: "remove", ref: kw("fatigue") }], "person", ts);
  assert.equal(listSelection(dir).length, 0);
  assert.deepEqual([...touchedSelection(dir)], [selectionKey(kw("fatigue"))]);
});

test("an item held only implicitly (the older project keywords) can be removed, and stays removed", async (t) => {
  const dir = workspace(t);
  const implicit = new Set([selectionKey(kw("fatigue"))]);
  const removed = await changeSelection(
    dir,
    [{ op: "remove", ref: kw("fatigue") }],
    "person",
    ts,
    implicit,
  );
  assert.deepEqual(removed.changed, [kw("fatigue")]);
  const again = await changeSelection(
    dir,
    [{ op: "remove", ref: kw("fatigue") }],
    "person",
    ts,
    implicit,
  );
  assert.deepEqual(again.changed, []);
  const added = await changeSelection(
    dir,
    [{ op: "add", ref: kw("fatigue") }],
    "person",
    ts,
    implicit,
  );
  assert.deepEqual(added.changed, [kw("fatigue")]);
});
