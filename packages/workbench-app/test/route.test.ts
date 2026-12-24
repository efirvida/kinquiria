import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addressValue,
  goFile,
  HREF,
  mainManuscript,
  mapHref,
  noteHref,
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

test("the open note and the open map travel in the address", () => {
  const note = noteHref(".kinquiria/notes/a & b.md");
  assert.equal(parseRoute(note), "notes");
  assert.equal(addressValue(note, "note"), ".kinquiria/notes/a & b.md");
  const map = mapHref("maps/x.canvas", "n.md");
  assert.equal(parseRoute(map), "map");
  assert.equal(addressValue(map, "path"), "maps/x.canvas");
  assert.equal(addressValue(map, "note"), "n.md");
  assert.equal(addressValue(mapHref("maps/x.canvas"), "note"), undefined);
  assert.equal(addressValue("#/notes", "note"), undefined);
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
