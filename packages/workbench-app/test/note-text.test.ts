import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bodyOf,
  frontOf,
  mapName,
  proseOf,
  wordsOf,
} from "../src/renderer/views/notes/note-text.ts";

test("a note is read and written without its front matter, and the two make the file again", () => {
  const text = "---\ntags: [a]\n---\n\n# Title\n\nBody.\n";
  assert.equal(bodyOf(text), "# Title\n\nBody.\n");
  assert.equal(frontOf(text) + bodyOf(text), text);
  assert.equal(bodyOf("---\r\nid: R-0a1b2c3d\r\n---\r\nBody"), "Body");
  assert.equal(bodyOf("# Title\n\n---\n\nrule above\n"), "# Title\n\n---\n\nrule above\n");
  // Only a block at the very top is front matter.
  assert.equal(bodyOf("\n---\nx: 1\n---\nBody"), "\n---\nx: 1\n---\nBody");
  assert.equal(frontOf("Body"), "");
});

test("the title of a note is not said twice", () => {
  assert.equal(proseOf("---\nid: R-1\n---\n\n# Block  order\n\nBody.", "Block  order"), "Body.");
  assert.equal(proseOf("# Another heading\n\nBody.", "Block order"), "# Another heading\n\nBody.");
});

test("a map is called by its file, without folder and extension", () => {
  assert.equal(mapName("maps/Why joints fail.canvas"), "Why joints fail");
  assert.equal(mapName("a.CANVAS"), "a");
});

test("a card shows the words of a note, not its headings nor the address of a picture", () => {
  assert.equal(
    wordsOf("---\nid: R-1\n---\n\n# Title\n\nOne *line*.\n\n![A plot](../a.png)\n\nAnother."),
    "One *line*. Another.",
  );
  assert.equal(wordsOf("# Title\n\n![A plot](../a.png)"), "");
});
