import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addressValue,
  discoverPlace,
  goBuild,
  goFile,
  goNewKeyword,
  HREF,
  mainManuscript,
  mapHref,
  noteHref,
  parseRoute,
  resetProjectNavigation,
  resultsHref,
  systematicHref,
  systematicPlace,
  takePendingBuild,
  takePendingFile,
  takePendingKeyword,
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
  (globalThis as { window?: unknown }).window = { location: { hash: "#/library" } };
  goFile("manuscript/main.tex");
  assert.deepEqual(takePendingFile(), { path: "manuscript/main.tex", insert: undefined });
  assert.equal(takePendingFile(), undefined);
});

test("Discover has three ways to start and one page of results, and the old addresses still open", () => {
  assert.deepEqual(discoverPlace("#/discover"), { page: "question" });
  assert.deepEqual(discoverPlace("#/discover/options"), { page: "question", options: true });
  assert.deepEqual(discoverPlace("#/discover/works"), { page: "works" });
  assert.deepEqual(discoverPlace("#/discover/citations"), { page: "works" });
  assert.deepEqual(discoverPlace("#/discover/build"), { page: "build" });
  assert.deepEqual(discoverPlace("#/discover/build-2"), { page: "build", query: 2 });
  assert.deepEqual(discoverPlace("#/discover/results"), { page: "results" });
  const shown = { kind: "session", id: "a b/c" } as const;
  assert.deepEqual(discoverPlace(resultsHref(shown)), { page: "results", shown });
  for (const hash of ["#/discover/nothing", "#/discover/results/other/1", "#/library"])
    assert.equal(discoverPlace(hash), undefined, hash);
  assert.equal(parseRoute(resultsHref(shown)), "discover");
});

test("what Vocabulary sends to the search builder, and the way back, is taken once and stays in its project", () => {
  const target = globalThis as { window?: { location: { hash: string } } };
  const before = target.window;
  target.window = { location: { hash: "" } };
  try {
    const terms = [
      { name: "Models", kind: "theme", members: ["czm"] },
      { name: "s-n curve", kind: "keyword" },
    ] as const;
    goBuild(terms);
    assert.equal(target.window.location.hash, "#/discover/build");
    assert.deepEqual(takePendingBuild(), terms);
    assert.equal(takePendingBuild(), undefined);
    goNewKeyword("scarf repair");
    assert.equal(target.window.location.hash, HREF.keywords);
    assert.equal(takePendingKeyword(), "scarf repair");
    assert.equal(takePendingKeyword(), undefined);
    goBuild(terms);
    goNewKeyword("x");
    resetProjectNavigation();
    assert.equal(takePendingBuild(), undefined);
    assert.equal(takePendingKeyword(), undefined);
  } finally {
    if (before === undefined) delete target.window;
    else target.window = before;
  }
});

test("a systematic review keeps its id and its part in the address", () => {
  assert.equal(parseRoute("#/library/systematic"), "systematic");
  assert.equal(parseRoute(systematicHref("new")), "systematic");
  assert.deepEqual(systematicPlace(systematicHref("new")), { id: "new" });
  assert.equal(systematicHref("V-0001"), "#/library/systematic/V-0001");
  assert.deepEqual(systematicPlace("#/library/systematic/V-0001"), {
    id: "V-0001",
    part: "screening",
  });
  assert.deepEqual(systematicPlace(systematicHref("V-0012", "flow")), {
    id: "V-0012",
    part: "flow",
  });
  assert.equal(systematicPlace("#/library/systematic/V-0001/other"), undefined);
  assert.equal(systematicPlace("#/library/systematic/new/flow"), undefined);
  assert.equal(systematicPlace("#/library/systematic/../x"), undefined);
});
