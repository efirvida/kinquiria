import assert from "node:assert/strict";
import { test } from "node:test";
import {
  goFile,
  HREF,
  mainManuscript,
  parseRoute,
  takePendingFile,
} from "../src/renderer/route.ts";

test("Documents to review has its own hash route under the Library", () => {
  assert.equal(HREF.imports, "#/library/imports");
  assert.equal(parseRoute("#/library/imports"), "imports");
});

test("the existing import route is unchanged by the new documents route", () => {
  assert.equal(parseRoute("#/library/import"), "import");
  assert.equal(HREF.import, "#/library/import");
});

test("an unknown hash still shows the Library table", () => {
  assert.equal(parseRoute("#/library/no-such-view"), "library");
});

test("the Manuscripts entry opens the project's main manuscript, else its first .tex file, in Files", () => {
  assert.equal(
    mainManuscript({
      files: [{ path: "a/x.tex" }, { path: "manuscript/main.tex" }],
      main: "manuscript/main.tex",
    }),
    "manuscript/main.tex",
  );
  assert.equal(mainManuscript({ files: [{ path: "a/x.tex" }, { path: "b/y.tex" }] }), "a/x.tex");
  assert.equal(mainManuscript({ files: [] }), undefined);
});

test("a file handed to Files is taken once", () => {
  (globalThis as { window?: unknown }).window = { location: { hash: "" } };
  goFile("manuscript/main.tex");
  assert.equal(takePendingFile(), "manuscript/main.tex");
  assert.equal(takePendingFile(), undefined);
});
