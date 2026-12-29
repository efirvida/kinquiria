import assert from "node:assert/strict";
import { test } from "node:test";
import { namingRow } from "../src/renderer/views/files/naming-row.ts";
import type { Row } from "../src/renderer/views/files/useFileTree.ts";

const row = (path: string, kind: "dir" | "file", expanded = false): Row => ({
  entry: { path, name: path.split("/").at(-1) ?? "", kind },
  level: path.split("/").length,
  position: 1,
  siblings: 1,
  expanded,
});
const rows = [
  row("data", "dir", true),
  row("data/raw", "dir", true),
  row("data/raw/a.csv", "file"),
  row("data/coupons.csv", "file"),
  row("docs", "dir"),
  row("main.tex", "file"),
];

test("a new name is typed in its folder: a folder first, a file after the folders", () => {
  const at = (dir: string, folder: boolean) => {
    const found = namingRow(rows, { dir, folder });
    return found && [found.index, found.level];
  };
  assert.deepEqual(at("data", true), [1, 2]);
  assert.deepEqual(at("data", false), [3, 2]);
  assert.deepEqual(at("data/raw", false), [2, 3]);
  assert.deepEqual(at("docs", false), [5, 2]);
  assert.deepEqual(at("", true), [0, 1]);
  assert.deepEqual(at("", false), [5, 1]);
  // A folder that is made with its first file is not there: the nearest one is where the name is typed.
  assert.deepEqual(at("data/later", false), at("data", false));
  assert.deepEqual(at("figures", false), at("", false));
  // What it holds is still being read.
  assert.equal(at("docs/later", false), undefined);
  assert.deepEqual(namingRow([], { dir: "", folder: false }), {
    index: 0,
    level: 1,
    folder: false,
    instead: false,
  });
});

test("a name that is changed is typed in the place of its row", () => {
  assert.deepEqual(namingRow(rows, { path: "data/raw" }), {
    index: 1,
    level: 2,
    folder: true,
    instead: true,
  });
  assert.equal(namingRow(rows, { path: "gone.txt" }), undefined);
});
