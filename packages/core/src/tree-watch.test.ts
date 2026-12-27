import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stopWatching, touchTree, treeMark, unchanged } from "./tree-watch.js";

test("a folder is trusted until something changes under it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-tree-watch-"));
  try {
    const mark = treeMark(dir);
    assert.equal(unchanged(mark), true);
    writeFileSync(join(dir, "a.json"), "{}");
    await new Promise((done) => setTimeout(done, 300)); // the watcher's event arrives on a later turn
    assert.equal(unchanged(mark), false);
  } finally {
    stopWatching();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a change made in this process counts at once, with no wait for the event", () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-tree-watch-"));
  try {
    const mark = treeMark(dir);
    assert.equal(unchanged(mark), true);
    touchTree(dir);
    assert.equal(unchanged(mark), false);
    // By another of its names too.
    symlinkSync(dir, `${dir}-link`);
    const again = treeMark(`${dir}-link`);
    touchTree(dir);
    assert.equal(unchanged(again), false);
  } finally {
    stopWatching();
    rmSync(`${dir}-link`, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a folder that cannot be watched is never trusted", () => {
  assert.equal(treeMark(join(tmpdir(), "gs-does-not-exist-xyz")), undefined);
  assert.equal(unchanged(undefined), false);
});
