import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutFrom } from "../src/renderer/views/notes/note-about.ts";

test("a note is about a file, or some of its lines or rows", () => {
  assert.deepEqual(aboutFrom("file", "data/coupons.csv, rows 12 to 27"), {
    kind: "file",
    path: "data/coupons.csv",
    from: 12,
    to: 27,
  });
  assert.deepEqual(aboutFrom("file", "datos.csv, filas 3 a 9"), {
    kind: "file",
    path: "datos.csv",
    from: 3,
    to: 9,
  });
  assert.deepEqual(aboutFrom("file", "src/fit.py, line 8"), {
    kind: "file",
    path: "src/fit.py",
    from: 8,
    to: 8,
  });
  assert.deepEqual(aboutFrom("file", " main.tex "), { kind: "file", path: "main.tex" });
});

test("a note is about a web page, and about nothing when nothing was typed", () => {
  assert.deepEqual(aboutFrom("link", "https://example.org"), {
    kind: "link",
    url: "https://example.org",
  });
  assert.equal(aboutFrom("file", "  "), undefined);
});
