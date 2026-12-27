import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { changeSelection } from "./project-selection.js";
import { bindForms } from "./vocabulary.js";
import {
  CITATION_SCANNERS,
  type Citation,
  type CitationScanner,
  openProjectMembership,
  projectIndexPath,
} from "./vocabulary-index.js";
import { saveTheme } from "./vocabulary-taxonomy.js";

const ts = "2026-10-30T10:00:00Z";
const by = "human:ada";

/** A test-only scanner: `notes/*.txt`, one `<kind> <library> <id>` per line. The product has no such syntax. */
const fakeScanner: CitationScanner = {
  watch: ["notes"],
  scan(workspace) {
    const dir = join(workspace, "notes");
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .sort()
      .flatMap((name) =>
        readFileSync(join(dir, name), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line): Citation => {
            const [kind, libraryId, ...rest] = line.split(" ");
            const id = rest.join(" ");
            return {
              libraryId: libraryId ?? "",
              kind: kind as Citation["kind"],
              id,
              place: { kind: "note", label: name, path: `notes/${name}` },
            };
          }),
      );
  },
};

async function project(t: { after(fn: () => void): void }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "vocab-index-")));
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
  await saveTheme(root, {
    theme: { id: "cracks", label: "Cracks", definition: "d", includes: ["crack"], excludes: [] },
    approvedBy: by,
    ts,
  });
  const library = { id: "thesis", root };
  const libraries = [library];
  const cite = (name: string, ...lines: string[]) => {
    mkdirSync(join(dir, "notes"), { recursive: true });
    writeFileSync(join(dir, "notes", name), `${lines.join("\n")}\n`);
  };
  const open = (extra: object = {}) =>
    openProjectMembership({ workspace: dir, libraries, scanners: [fakeScanner], ...extra });
  return { dir, root, library, libraries, term: bound.conceptId, cite, open };
}
const where = (m: { cited: readonly { path: string }[] }) => m.cited.map((p) => p.path);

test("nothing is cited while no place holds a reference", async (t) => {
  const p = await project(t);
  assert.equal(CITATION_SCANNERS.length > 0, true);
  const m = openProjectMembership({ workspace: p.dir, libraries: p.libraries });
  assert.deepEqual(m.keyword("thesis", "meshe"), { selected: false, cited: [] });
  m.close();
});

test("a cited preferred term brings every variant, and itself", async (t) => {
  const p = await project(t);
  p.cite("a.txt", `term thesis ${p.term}`);
  const m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "meshe")), ["notes/a.txt"]);
  assert.deepEqual(where(m.keyword("thesis", "solver")), ["notes/a.txt"]);
  assert.deepEqual(where(m.term("thesis", p.term)), ["notes/a.txt"]);
  assert.deepEqual(m.keyword("thesis", "fatigue").cited, []);
  m.close();
});

test("a cited theme brings its Includes (terms expanded) and never its Excludes", async (t) => {
  const p = await project(t);
  p.cite("b.txt", "theme thesis numerics");
  const m = p.open();
  for (const form of ["meshe", "solver", "fatigue"])
    assert.deepEqual(where(m.keyword("thesis", form)), ["notes/b.txt"], form);
  assert.deepEqual(m.keyword("thesis", "rain").cited, []);
  assert.deepEqual(m.keyword("thesis", "crack").cited, []);
  assert.deepEqual(where(m.term("thesis", p.term)), ["notes/b.txt"]);
  assert.deepEqual(where(m.theme("thesis", "numerics")), ["notes/b.txt"]);
  assert.deepEqual(m.theme("thesis", "cracks").cited, []);
  m.close();
});

test("a cited taxonomy brings every theme and every Include of the library", async (t) => {
  const p = await project(t);
  p.cite("c.txt", "taxonomy thesis taxonomy", "keyword thesis lonely");
  const m = p.open();
  for (const form of ["meshe", "fatigue", "crack", "lonely"])
    assert.deepEqual(where(m.keyword("thesis", form)), ["notes/c.txt"], form);
  assert.deepEqual(m.keyword("thesis", "rain").cited, []);
  assert.deepEqual(where(m.theme("thesis", "cracks")), ["notes/c.txt"]);
  m.close();
});

test("one item cited in two places lists both; selection is told apart from citation", async (t) => {
  const p = await project(t);
  p.cite("a.txt", "keyword thesis fatigue");
  p.cite("b.txt", "theme thesis numerics");
  await changeSelection(
    p.dir,
    [{ op: "add", ref: { libraryId: "thesis", kind: "keyword", id: "crack" } }],
    "person",
    ts,
  );
  const m = p.open({
    extraSelected: [{ libraryId: "thesis", kind: "keyword", id: "legacy" }],
  });
  assert.deepEqual(where(m.keyword("thesis", "fatigue")).sort(), ["notes/a.txt", "notes/b.txt"]);
  assert.equal(m.keyword("thesis", "fatigue").selected, false);
  assert.deepEqual(m.keyword("thesis", "crack"), { selected: true, cited: [] });
  assert.equal(m.keyword("thesis", "legacy").selected, true);
  m.close();
});

test("the index is derived: deleting it gives the same answers", async (t) => {
  const p = await project(t);
  p.cite("b.txt", "theme thesis numerics");
  const answers = () => {
    const m = p.open();
    const out = ["meshe", "solver", "fatigue", "rain", "crack"].map((f) =>
      JSON.stringify(m.keyword("thesis", f)),
    );
    m.close();
    return out;
  };
  const before = answers();
  const file = projectIndexPath(p.dir);
  assert.equal(existsSync(file), true);
  rmSync(file);
  assert.deepEqual(answers(), before);
  // A file that is not a database is replaced, not repaired.
  writeFileSync(file, "garbage");
  assert.deepEqual(answers(), before);
});

test("one database holds every library of the path, keyed by library", async (t) => {
  const p = await project(t);
  const other = join(p.dir, "libs", "lab");
  mkdirSync(other, { recursive: true });
  await bindForms(other, {
    preferredLabel: "Cracks",
    forms: ["crack growth", "fatigue crack"],
    approvedBy: by,
    ts,
  });
  const lab = { id: "lab", root: other };
  p.cite("a.txt", "keyword thesis fatigue", "keyword lab fatigue crack");
  const m = openProjectMembership({
    workspace: p.dir,
    libraries: [p.library, lab],
    scanners: [fakeScanner],
  });
  assert.deepEqual(where(m.keyword("thesis", "fatigue")), ["notes/a.txt"]);
  assert.deepEqual(m.keyword("lab", "fatigue").cited, []);
  assert.deepEqual(where(m.keyword("lab", "fatigue crack")), ["notes/a.txt"]);
  m.close();
  const derived = readdirSync(layoutPath(p.dir, "applicationFolder")).filter((n) =>
    n.endsWith(".sqlite"),
  );
  assert.deepEqual(derived, ["project-index.sqlite"]);
});

test("a change in the places or in the vocabulary is seen at once", async (t) => {
  const p = await project(t);
  p.cite("b.txt", "theme thesis numerics");
  let m = p.open();
  assert.deepEqual(m.keyword("thesis", "crack").cited, []);
  m.close();
  p.cite("d.txt", "theme thesis cracks");
  m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "crack")), ["notes/d.txt"]);
  m.close();
  // A new variant of a term that a cited theme includes is cited from now on, by the theme and by the term.
  await bindForms(p.root, {
    conceptId: p.term,
    forms: ["mesh refinement"],
    approvedBy: by,
    ts,
  });
  p.cite("e.txt", `term thesis ${p.term}`);
  m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "mesh refinement")), ["notes/b.txt", "notes/e.txt"]);
  m.close();
  rmSync(join(p.dir, "notes", "e.txt"));
  m = p.open();
  assert.deepEqual(where(m.keyword("thesis", "mesh refinement")), ["notes/b.txt"]);
  m.close();
});

test("the index lives in the project's application folder and never inside a library", async (t) => {
  const p = await project(t);
  p.open().close();
  assert.equal(projectIndexPath(p.dir), layoutPath(p.dir, "projectIndex"));
  assert.equal(existsSync(layoutPath(p.root, "applicationFolder")), false);
  assert.deepEqual(readdirSync(join(p.root, "vocabulary")).sort(), [
    "concepts.jsonl",
    "taxonomy.jsonl",
  ]);
});
