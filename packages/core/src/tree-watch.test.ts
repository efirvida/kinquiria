import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { changedSince, stopWatching, touchTree, treeMark, unchanged } from "./tree-watch.js";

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

test("a folder that was removed is let go, and one made again in its place is watched anew", async () => {
  const root = mkdtempSync(join(tmpdir(), "tree-watch-gone-"));
  try {
    const before = treeMark(root);
    assert.equal(unchanged(before), true);
    rmSync(root, { recursive: true });
    assert.equal(unchanged(before), false, "it is gone, whether or not its watcher told it yet");
    mkdirSync(root);
    const again = treeMark(root);
    assert.equal(unchanged(again), true);
    // On macOS a folder begins to be watched a moment after it is asked for: it writes until it is seen.
    for (let i = 0; i < 50 && unchanged(again); i++) {
      writeFileSync(join(root, "new.txt"), String(i));
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(unchanged(again), false);
  } finally {
    stopWatching();
    rmSync(root, { recursive: true, force: true });
  }
});

test("what changed is told by its path, and nothing is told when it is not known", () => {
  const root = mkdtempSync(join(tmpdir(), "gs-tree-paths-"));
  try {
    const mark = treeMark(root);
    assert.deepEqual([...(changedSince(mark) ?? ["?"])], []);
    touchTree(root, ["library/sources/S-0001.json"]);
    const later = treeMark(root);
    touchTree(root, ["library\\versions\\V-0001.json"]);
    assert.deepEqual(
      [...(changedSince(mark) ?? [])],
      ["library/sources/S-0001.json", "library/versions/V-0001.json"],
    );
    assert.deepEqual([...(changedSince(later) ?? [])], ["library/versions/V-0001.json"]);
    touchTree(root);
    assert.equal(changedSince(later), undefined, "a change with no path may be any");
    assert.equal(changedSince(undefined), undefined);
  } finally {
    stopWatching();
    rmSync(root, { recursive: true, force: true });
  }
});
