import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { checkName, reasonOf } from "../src/renderer/views/files/newEntry.ts";

test("a file name goes under the folder, and the root has no prefix", () => {
  assert.deepEqual(checkName("notes.md", "file", "data"), { path: "data/notes.md" });
  assert.deepEqual(checkName("  notes.md ", "file", ""), { path: "notes.md" });
});

test("a folder name may nest with /, and a trailing / is dropped", () => {
  assert.deepEqual(checkName("a/b/", "folder", "data"), { path: "data/a/b" });
});

test("a file name is one name", () => {
  assert.ok("error" in checkName("a/b.md", "file", ""));
});

test("empty, absolute, .., . , .git and empty parts are refused with a reason", () => {
  for (const [name, kind] of [
    ["", "file"],
    ["   ", "folder"],
    ["/etc/x", "file"],
    ["\\x", "file"],
    ["C:x", "file"],
    ["/abs", "folder"],
    ["..", "folder"],
    ["a/../b", "folder"],
    ["./a", "folder"],
    [".git", "folder"],
    ["a/.git/b", "folder"],
    ["a//b", "folder"],
    ["a\0b", "file"],
  ] as const) {
    const checked = checkName(name, kind, "d");
    assert.ok("error" in checked && checked.error.length > 0, JSON.stringify(name));
  }
});

test(".gitignore and a name merely containing .. are allowed", () => {
  assert.deepEqual(checkName(".gitignore", "file", ""), { path: ".gitignore" });
  assert.deepEqual(checkName("a..b", "file", ""), { path: "a..b" });
});

test("the server's reason is said as a sentence, an existing name as the mockup says it", () => {
  assert.equal(
    reasonOf("already exists", "coupons.csv", "data"),
    "“coupons.csv” already exists in data/.",
  );
  assert.equal(reasonOf("already exists", "x", ""), "“x” already exists in the project.");
  assert.equal(
    reasonOf("path must remain inside the project", "x", ""),
    "Path must remain inside the project.",
  );
});
