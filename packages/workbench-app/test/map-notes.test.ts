import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyOf, MAX_TITLE, nameFor, noteName } from "../src/renderer/views/map/note-text.ts";

test("a note is called by its file name, without folder and extension", () => {
  assert.equal(
    noteName(".kinquiria/notes/spectrum-loading-hypotheses.md"),
    "spectrum-loading-hypotheses",
  );
  assert.equal(noteName("a.MD"), "a");
  assert.equal(noteName("notes/pensée-δσ.md"), "pensée-δσ");
});

test("Reading draws the note without its front matter, and a note with none whole", () => {
  assert.equal(bodyOf("---\ntags: [a]\n---\n\n# Title\n\nBody.\n"), "\n# Title\n\nBody.\n");
  assert.equal(bodyOf("---\r\nid: R-0a1b2c3d\r\n---\r\nBody"), "Body");
  assert.equal(bodyOf("# Title\n\n---\n\nrule above\n"), "# Title\n\n---\n\nrule above\n");
  // Only a block at the very top is front matter.
  assert.equal(bodyOf("\n---\nx: 1\n---\nBody"), "\n---\nx: 1\n---\nBody");
});

test("a note's title is one line of at most 120 characters, kept as typed but for its edges", () => {
  assert.deepEqual(nameFor("note", "  Señal de fatiga  "), { name: "Señal de fatiga" });
  assert.deepEqual(nameFor("note", "疲労寿命"), { name: "疲労寿命" });
  assert.deepEqual(nameFor("note", "x".repeat(MAX_TITLE)), { name: "x".repeat(MAX_TITLE) });
  for (const typed of [
    "",
    "   ",
    "x".repeat(MAX_TITLE + 1),
    "two\nlines",
    "tab\there",
    "nul\u0000",
  ])
    assert.ok("problem" in nameFor("note", typed), JSON.stringify(typed));
});

test("a map's name becomes its file, one folder level only", () => {
  assert.deepEqual(nameFor("map", " ideas "), { name: "ideas", file: "ideas.canvas" });
  assert.deepEqual(nameFor("map", "ideas.canvas"), { name: "ideas", file: "ideas.canvas" });
  for (const typed of ["", "a/b", "a\\b", ".hidden"])
    assert.ok("problem" in nameFor("map", typed), typed);
});
