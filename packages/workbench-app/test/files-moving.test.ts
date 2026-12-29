import assert from "node:assert/strict";
import { test } from "node:test";
import { folderOf, movesInto } from "../src/renderer/views/files/moving.ts";
import { createTabHistory } from "../src/renderer/views/files/tab-history.ts";

test("what goes to a folder: not what is there, not what is inside another that goes, and no folder into itself", () => {
  assert.deepEqual(movesInto(["data", "data/a.csv", "b.csv"], "old"), [
    { from: "data", to: "old/data" },
    { from: "b.csv", to: "old/b.csv" },
  ]);
  assert.deepEqual(movesInto(["old/b.csv", "old", "a"], "old"), [{ from: "a", to: "old/a" }]);
  assert.deepEqual(movesInto(["old"], "old/deep"), []);
  assert.deepEqual(movesInto(["old/b.csv", "a"], ""), [{ from: "old/b.csv", to: "b.csv" }]);
  assert.equal(folderOf({ path: "data", kind: "dir" }), "data");
  assert.equal(folderOf({ path: "data/a.csv", kind: "file" }), "data");
  assert.equal(folderOf(undefined), "");
});

test("the tabs in the order they were read, and the ones closed, follow a new name and a deletion", () => {
  const history = createTabHistory();
  for (const path of ["data/a", "data/b", "c"]) history.saw(path);
  history.saw("data/a");
  assert.deepEqual(history.latest(["data/a", "data/b", "c", "new"]), [
    "data/a",
    "c",
    "data/b",
    "new",
  ]);
  history.closed("c");
  history.closed("data/b");
  history.moved("data", "raw");
  assert.equal(history.reopen(["raw/a"]), "raw/b");
  history.gone("c");
  assert.equal(history.reopen(["raw/a"]), undefined);
});
