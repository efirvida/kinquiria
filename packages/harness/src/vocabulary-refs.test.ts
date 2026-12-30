import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutRelative } from "@kinquiria/core";
import { removeSavedSearch, saveSavedSearch } from "./discover-store.js";
import { bindForms } from "./vocabulary.js";
import { openProjectMembership } from "./vocabulary-index.js";
import {
  findBrokenCitations,
  parseVocabularyRefs,
  VOCABULARY_SCANNERS,
} from "./vocabulary-refs.js";
import { saveTheme } from "./vocabulary-taxonomy.js";

const ts = "2026-10-30T10:00:00Z";
const by = "human:ada";

test("the four reference forms parse to a kind, a library and an id", () => {
  const { refs, malformed } = parseVocabularyRefs(
    "See [[kw:thesis/mesh refinement]], [[term:thesis/C-0001]], [[theme:lab/numerics|Numerics]] and [[taxonomy:thesis]].",
  );
  assert.deepEqual(malformed, []);
  assert.deepEqual(
    refs.map((r) => [r.kind, r.libraryId, r.id]),
    [
      ["keyword", "thesis", "mesh refinement"],
      ["term", "thesis", "C-0001"],
      ["theme", "lab", "numerics"],
      ["taxonomy", "thesis", "taxonomy"],
    ],
  );
});

test("a keyword id is read as its normal form", () => {
  const { refs } = parseVocabularyRefs("[[kw:thesis/Mesh  Refinement]]");
  assert.equal(refs[0]?.id, "mesh refinement");
});

test("claim links and canvas source links are not vocabulary references", () => {
  const { refs, malformed } = parseVocabularyRefs(
    "[[C-0001]] [[C-12|claim]] [[ref:thesis:src-1]] [[some note]] [[keyword]] [[kw]]",
  );
  assert.deepEqual(refs, []);
  assert.deepEqual(malformed, []);
});

test("a reference missing its library or id is reported as malformed, not dropped", () => {
  const { refs, malformed } = parseVocabularyRefs(
    "[[kw:]] [[kw:thesis]] [[kw:/x]] [[term:thesis/]] [[taxonomy:]] [[taxonomy:thesis/extra]]",
  );
  assert.deepEqual(refs, []);
  assert.equal(malformed.length, 6);
});

async function project(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), "vocab-refs-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "libs", "thesis");
  mkdirSync(root, { recursive: true });
  const bound = await bindForms(root, {
    preferredLabel: "Mesh",
    forms: ["meshe", "solver"],
    approvedBy: by,
    ts,
  });
  await saveTheme(root, {
    theme: {
      id: "numerics",
      label: "Numerics",
      definition: "d",
      includes: [bound.conceptId, "fatigue"],
      excludes: ["rain"],
    },
    approvedBy: by,
    ts,
  });
  const libraries = [{ id: "thesis", root }];
  const put = (path: string, text: string) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const open = () => openProjectMembership({ workspace: dir, libraries });
  return { dir, libraries, term: bound.conceptId, put, open };
}
/** A note of the project, where the layout keeps notes. */
const note = (name: string) => layoutRelative("notes", name);

const where = (m: { cited: readonly { path: string }[] }) => m.cited.map((p) => p.path);

test("the scanners are installed for notes, maps, manuscripts and saved searches", () => {
  assert.equal(VOCABULARY_SCANNERS.length, 4);
});

test("a note cites a term: the term and every variant are in the project, with where", async (t) => {
  const p = await project(t);
  p.put(note("idea.md"), `# Idea\n\nUses [[term:thesis/${p.term}]] heavily.\n`);
  const m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "meshe")), [note("idea.md")]);
  assert.deepEqual(where(m.keyword("thesis", "solver")), [note("idea.md")]);
  assert.deepEqual(where(m.term("thesis", p.term)), [note("idea.md")]);
  assert.equal(m.keyword("thesis", "meshe").cited[0]?.kind, "note");
  assert.deepEqual(m.keyword("thesis", "fatigue").cited, []);
  m.close();
});

test("a saved search cites what its words were chosen from, by its name, until it is removed", async (t) => {
  const p = await project(t);
  const search = {
    name: "Mesh and wear",
    query: "mesh OR wear",
    providers: ["openalex"],
    ts,
    cites: [`term:thesis/${p.term}`, "kw:thesis/wear"],
  };
  const { id } = saveSavedSearch(p.dir, search);
  // One that was only written cites nothing, although it has the same words.
  const { cites: _, ...written } = search;
  saveSavedSearch(p.dir, { ...written, name: "By hand" });
  const cited = () => {
    const m = p.open();
    const all = [m.keyword("thesis", "solver"), m.keyword("thesis", "wear")].map((one) =>
      one.cited.map(({ kind, label }) => `${kind} ${label}`),
    );
    m.close();
    return all;
  };
  assert.deepEqual(cited(), [["saved-search Mesh and wear"], ["saved-search Mesh and wear"]]);
  removeSavedSearch(p.dir, id);
  assert.deepEqual(cited(), [[], []]);
});

test("Excludes bring nothing: a cited theme brings its Includes only", async (t) => {
  const p = await project(t);
  p.put(note("theme.md"), "[[theme:thesis/numerics]]");
  const m = p.open();
  for (const form of ["meshe", "solver", "fatigue"])
    assert.deepEqual(where(m.keyword("thesis", form)), [note("theme.md")], form);
  assert.deepEqual(m.keyword("thesis", "rain").cited, []);
  m.close();
});

test("a cited taxonomy brings the Includes of every theme", async (t) => {
  const p = await project(t);
  p.put(note("tax.md"), "[[taxonomy:thesis]]");
  const m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "fatigue")), [note("tax.md")]);
  assert.deepEqual(where(m.theme("thesis", "numerics")), [note("tax.md")]);
  assert.deepEqual(m.keyword("thesis", "rain").cited, []);
  m.close();
});

test("a canvas cites from its text nodes only, and says it is a map", async (t) => {
  const p = await project(t);
  p.put(
    "maps/overview.canvas",
    JSON.stringify({
      nodes: [
        { id: "a", type: "text", x: 0, y: 0, width: 1, height: 1, text: "[[kw:thesis/fatigue]]" },
        { id: "b", type: "file", x: 0, y: 0, width: 1, height: 1, file: "[[kw:thesis/crack]]" },
      ],
      edges: [{ id: "e", fromNode: "a", toNode: "b", label: "[[kw:thesis/rain]]" }],
    }),
  );
  const m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "fatigue")), ["maps/overview.canvas"]);
  assert.equal(m.keyword("thesis", "fatigue").cited[0]?.kind, "map");
  assert.deepEqual(m.keyword("thesis", "crack").cited, []);
  assert.deepEqual(m.keyword("thesis", "rain").cited, []);
  m.close();
});

test("a manuscript cites from LaTeX source; a commented line cites nothing", async (t) => {
  const p = await project(t);
  p.put(
    "paper/main.tex",
    "\\section{Methods}\nWe use [[kw:thesis/fatigue]].\n% [[kw:thesis/crack]]\n50\\% of [[kw:thesis/rain]] % [[kw:thesis/solver]]\n",
  );
  const m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "fatigue")), ["paper/main.tex"]);
  assert.equal(m.keyword("thesis", "fatigue").cited[0]?.kind, "manuscript");
  assert.deepEqual(where(m.keyword("thesis", "rain")), ["paper/main.tex"]);
  assert.deepEqual(m.keyword("thesis", "crack").cited, []);
  assert.deepEqual(m.keyword("thesis", "solver").cited, []);
  m.close();
});

test("claim links and source links in notes cite no keyword", async (t) => {
  const p = await project(t);
  p.put(note("n.md"), `[[${p.term}]] [[ref:thesis:src-1]] [[C-0001]]`);
  const m = p.open();
  assert.deepEqual(m.term("thesis", p.term).cited, []);
  assert.deepEqual(m.keyword("thesis", "meshe").cited, []);
  m.close();
});

test("a broken reference is reported with where, and cites nothing", async (t) => {
  const p = await project(t);
  p.put(
    note("broken.md"),
    "[[kw:nowhere/x]] [[term:thesis/C-9999]] [[theme:thesis/ghost]] [[taxonomy:nowhere]] [[kw:thesis]] [[kw:thesis/fatigue]]",
  );
  const broken = findBrokenCitations(p.dir, p.libraries);
  assert.deepEqual(
    broken.map((b) => [b.raw, b.reason]),
    [
      ["[[kw:thesis]]", "malformed"],
      ["[[kw:nowhere/x]]", "unknown_library"],
      ["[[term:thesis/C-9999]]", "unknown_id"],
      ["[[theme:thesis/ghost]]", "unknown_id"],
      ["[[taxonomy:nowhere]]", "unknown_library"],
    ],
  );
  assert.ok(broken.every((b) => b.place.path === note("broken.md")));
  const m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "fatigue")), [note("broken.md")]);
  assert.deepEqual(m.term("thesis", "C-9999").cited, []);
  assert.deepEqual(m.keyword("nowhere", "x").cited, []);
  m.close();
});

test("editing or deleting a note changes what is cited at once", async (t) => {
  const p = await project(t);
  p.put(note("a.md"), "[[kw:thesis/fatigue]]");
  let m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "fatigue")), [note("a.md")]);
  m.close();
  p.put(note("a.md"), "[[kw:thesis/crack]]");
  m = p.open();
  assert.deepEqual(m.keyword("thesis", "fatigue").cited, []);
  assert.deepEqual(where(m.keyword("thesis", "crack")), [note("a.md")]);
  m.close();
  rmSync(join(p.dir, note("a.md")));
  m = p.open();
  assert.deepEqual(m.keyword("thesis", "crack").cited, []);
  m.close();
});

test("of a library only its notes are looked at, not its records", () => {
  const workspace = mkdtempSync(join(tmpdir(), "refs-library-"));
  try {
    const library = join(workspace, "libs", "thesis");
    for (const folder of ["library/sources", "ledger/journal", "notes"])
      mkdirSync(join(library, folder), { recursive: true });
    writeFileSync(join(library, "library.json"), "{}");
    for (const path of ["library/sources/a.md", "ledger/journal/b.md", "notes/N-1.c.md"])
      writeFileSync(join(library, path), "[[term:thesis/C-1]]");
    mkdirSync(join(workspace, "library"));
    writeFileSync(join(workspace, "library", "mine.md"), "[[term:thesis/C-1]]");
    assert.deepEqual(
      findBrokenCitations(workspace, []).map(({ place }) => place.path),
      ["library/mine.md", "libs/thesis/notes/N-1.c.md"],
    );
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("a keyword can have a # in its words", () => {
  const { refs, malformed } = parseVocabularyRefs(
    "[[kw:thesis/C#]] [[kw:thesis/#hashtag|tag]] [[theme:thesis/TH-1#part]]",
  );
  assert.deepEqual(malformed, []);
  assert.deepEqual(
    refs.map(({ id }) => id),
    ["c#", "#hashtag", "TH-1"],
  );
});
