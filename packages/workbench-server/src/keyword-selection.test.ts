/** ADR-0038 decisions 4 and 5, ADR-0039: the project's selection, what it cites, and the derived index. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { type Citation, type CitationScanner, readProject, writeProject } from "@kinquiria/harness";
import { errorOf, type Harness, withHarness } from "./test-support.js";

/** Test-only: `notes/*.txt`, one `<kind> <library> <id>` per line. The product has no such syntax (ADR-0039). */
const scanner: CitationScanner = {
  watch: [layoutRelative("notes")],
  scan(workspace) {
    const dir = layoutPath(workspace, "notes");
    return readdirSync(dir)
      .filter((name) => name.endsWith(".txt"))
      .sort()
      .flatMap((name) =>
        readFileSync(join(dir, name), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line): Citation => {
            const [kind, libraryId, id] = line.split(" ");
            return {
              libraryId: libraryId ?? "",
              kind: kind as Citation["kind"],
              id: id ?? "",
              place: { kind: "note", label: name, path: layoutRelative("notes", name) },
            };
          }),
      );
  },
};
const cite = (h: Harness, name: string, ...lines: string[]) => {
  mkdirSync(layoutPath(h.fixture.projectDir, "notes"), { recursive: true });
  writeFileSync(layoutPath(h.fixture.projectDir, "notes", name), `${lines.join("\n")}\n`);
};
const kw = (id: string, libraryId = "thesis") => ({ libraryId, kind: "keyword" as const, id });

test("a project selects keywords, terms and themes by qualified reference, and removes them", () =>
  withHarness(async (h) => {
    assert.deepEqual((await h.call("keywords.selection.list", {})).items, []);
    const { conceptId } = await h.call("vocabulary.concept.bind", {
      libraryId: "thesis",
      preferredLabel: "Mesh",
      forms: ["meshe", "solver"],
    });
    const { themeId } = await h.call("taxonomy.theme.save", {
      libraryId: "thesis",
      theme: { label: "Numerics", definition: "d", includes: ["meshe"] },
    });
    const added = await h.call("keywords.selection.add", {
      items: [
        kw("meshe"),
        { libraryId: "thesis", kind: "term", id: conceptId },
        { libraryId: "thesis", kind: "theme", id: themeId },
      ],
    });
    assert.deepEqual(added, { added: 3, existing: 0 });
    assert.deepEqual(await h.call("keywords.selection.add", { items: [kw("meshe")] }), {
      added: 0,
      existing: 1,
    });
    const listed = await h.call("keywords.selection.list", {});
    assert.deepEqual(
      listed.items.map((i) => [i.kind, i.id, i.label, i.resolved, i.legacy]),
      [
        ["keyword", "meshe", "meshe", true, false],
        ["term", conceptId, "Mesh", true, false],
        ["theme", themeId, "Numerics", true, false],
      ],
    );
    assert.equal(
      listed.items.every((i) => i.inProject.selected),
      true,
    );
    assert.deepEqual(listed.counts.keywords, { selected: 1, cited: 0, inProject: 1 });
    assert.deepEqual(listed.counts.terms, { selected: 1, cited: 0, inProject: 1 });
    // The log is a plain append-only file of the project, not of a library.
    const log = join(h.fixture.projectDir, ".workbench/selection/selection.jsonl");
    assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 3);
    assert.equal(existsSync(join(h.fixture.thesisRoot, ".workbench")), false);

    const removed = await h.call("keywords.selection.remove", {
      items: [kw("meshe"), kw("solver")],
    });
    assert.deepEqual(removed, { removed: 1, missing: 1, stillInProject: [] });
    assert.equal((await h.call("keywords.selection.list", {})).items.length, 2);
    assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 4);
    assert.ok(h.events.some((e) => e.event === "keywords.changed"));
  }));

test("an unknown library or item is refused and nothing is written", () =>
  withHarness(async (h) => {
    assert.equal(
      errorOf(await h.raw("keywords.selection.add", { items: [kw("meshe", "nowhere")] })).code,
      "not_found",
    );
    for (const item of [
      kw("no such keyword"),
      { libraryId: "thesis", kind: "term" as const, id: "C-9999" },
      { libraryId: "thesis", kind: "theme" as const, id: "no-theme" },
    ])
      assert.equal(
        errorOf(await h.raw("keywords.selection.add", { items: [kw("meshe"), item] })).code,
        "unknown_item",
      );
    assert.equal(
      existsSync(join(h.fixture.projectDir, ".workbench/selection/selection.jsonl")),
      false,
    );
    for (const items of [[], Array.from({ length: 201 }, () => kw("meshe"))])
      assert.equal(
        errorOf(await h.raw("keywords.selection.add", { items })).code,
        "invalid_params",
      );
  }));

test("a read-only library can be selected from: the selection is the project's", () =>
  withHarness(async (h) => {
    const descriptor = readProject(h.fixture.projectDir);
    assert.ok(descriptor?.libraries);
    const libraries = descriptor.libraries;
    const setLab = (readOnly: boolean) =>
      writeProject(h.fixture.projectDir, {
        ...descriptor,
        libraries: libraries.map((l) =>
          l.id === "lab-shared" ? { ...l, read_only: readOnly } : l,
        ),
      });
    setLab(false);
    await h.call("keywords.manual.create", { libraryId: "lab-shared", label: "Crack growth" });
    setLab(true);
    const added = await h.call("keywords.selection.add", {
      items: [kw("crack growth", "lab-shared")],
    });
    assert.equal(added.added, 1);
    assert.equal(
      errorOf(await h.raw("keywords.manual.create", { libraryId: "lab-shared", label: "x" })).code,
      "read_only_library",
    );
    const only = await h.call("keywords.selection.list", { libraryId: "thesis" });
    assert.deepEqual(only.items, []);
  }));

test("the older project keywords count as selected without being rewritten, and a removal outranks them", () =>
  withHarness(async (h) => {
    await h.call("keywords.project.add", {
      labels: [{ label: "Meshes" }, { label: "Unmatched thing" }],
    });
    const base = join(h.fixture.projectDir, ".workbench/keywords/base.json");
    const before = readFileSync(base, "utf8");
    const listed = await h.call("keywords.selection.list", {});
    assert.deepEqual(
      listed.items.map((i) => [i.libraryId, i.id, i.legacy, i.inProject.selected]),
      [["thesis", "meshe", true, true]],
    );
    assert.deepEqual(listed.legacy.unresolved, ["Unmatched thing"]);
    // The provenance row says so too.
    const row = (await h.call("keywords.provenance", { libraryId: "thesis" })).keywords.find(
      (r) => r.normalForm === "meshe",
    );
    assert.equal(row?.inProject?.selected, true);

    assert.equal((await h.call("keywords.selection.add", { items: [kw("meshe")] })).existing, 1);
    assert.equal((await h.call("keywords.selection.remove", { items: [kw("meshe")] })).removed, 1);
    assert.deepEqual((await h.call("keywords.selection.list", {})).items, []);
    const gone = (await h.call("keywords.provenance", { libraryId: "thesis" })).keywords.find(
      (r) => r.normalForm === "meshe",
    );
    assert.equal(gone?.inProject?.selected, false);
    // Nothing of the older store was touched or lost.
    assert.equal(readFileSync(base, "utf8"), before);
    assert.equal((await h.call("keywords.project.list", {})).keywords.length, 2);
  }));

test("rows of keywords, preferred terms and themes say whether the project selected and cites them", () =>
  withHarness(
    async (h) => {
      const { conceptId } = await h.call("vocabulary.concept.bind", {
        libraryId: "thesis",
        preferredLabel: "Mesh",
        forms: ["meshe", "solver"],
      });
      const { themeId } = await h.call("taxonomy.theme.save", {
        libraryId: "thesis",
        theme: { label: "Numerics", definition: "d", includes: [conceptId], excludes: ["rain"] },
      });
      cite(h, "a.txt", `theme thesis ${themeId}`);
      await h.call("keywords.selection.add", { items: [kw("meshe")] });

      const rows = (await h.call("keywords.provenance", { libraryId: "thesis" })).keywords;
      const at = (form: string) => rows.find((r) => r.normalForm === form)?.inProject;
      assert.deepEqual(at("meshe"), {
        selected: true,
        cited: [{ kind: "note", label: "a.txt", path: layoutRelative("notes", "a.txt") }],
      });
      assert.equal(at("solver")?.selected, false);
      assert.deepEqual(
        at("solver")?.cited.map((p) => p.path),
        [layoutRelative("notes", "a.txt")],
      );

      const concept = (await h.call("vocabulary.concepts.list", { libraryId: "thesis" }))
        .concepts[0];
      assert.deepEqual(
        concept?.inProject?.cited.map((p) => p.path),
        [layoutRelative("notes", "a.txt")],
      );
      const theme = (await h.call("taxonomy.get", { libraryId: "thesis" })).themes.find(
        (t) => t.id === themeId,
      );
      assert.deepEqual(theme?.inProject, {
        selected: false,
        cited: [{ kind: "note", label: "a.txt", path: layoutRelative("notes", "a.txt") }],
      });
    },
    { citationScanners: [scanner] },
  ));

test('the cited keywords are listed apart from the selected and counted for "In project N"', () =>
  withHarness(
    async (h) => {
      await h.call("taxonomy.theme.save", {
        libraryId: "thesis",
        theme: {
          label: "Numerics",
          definition: "d",
          includes: ["meshe", "solver"],
          excludes: ["rain"],
        },
      });
      const themeId = (await h.call("taxonomy.get", { libraryId: "thesis" })).themes.find(
        (t) => t.label === "Numerics",
      )?.id;
      assert.ok(themeId);
      cite(h, "a.txt", `theme thesis ${themeId}`);
      await h.call("keywords.selection.add", { items: [kw("meshe")] });
      const listed = await h.call("keywords.selection.list", {});
      assert.deepEqual(
        listed.cited.map((c) => [c.kind, c.id]),
        [
          ["keyword", "solver"],
          ["theme", themeId],
        ],
      );
      assert.deepEqual(listed.counts.keywords, { selected: 1, cited: 1, inProject: 2 });
      assert.deepEqual(listed.counts.themes, { selected: 0, cited: 1, inProject: 1 });
      // Excludes bring nothing in.
      assert.equal(
        listed.cited.some((c) => c.id === "rain"),
        false,
      );

      // A cited keyword leaves the selection but stays in the project, and says where.
      const removed = await h.call("keywords.selection.remove", { items: [kw("meshe")] });
      assert.equal(removed.removed, 1);
      assert.deepEqual(
        removed.stillInProject.map((c) => [c.id, c.cited.map((p) => p.path)]),
        [["meshe", [layoutRelative("notes", "a.txt")]]],
      );
      const after = await h.call("keywords.selection.list", {});
      assert.deepEqual(after.counts.keywords, { selected: 0, cited: 2, inProject: 2 });

      // Deleting the citation removes it: derived on read, never stored as a selection.
      rmSync(layoutPath(h.fixture.projectDir, "notes", "a.txt"));
      const gone = await h.call("keywords.selection.list", {});
      assert.deepEqual(gone.cited, []);
      assert.deepEqual(gone.counts.keywords, { selected: 0, cited: 0, inProject: 0 });
    },
    { citationScanners: [scanner] },
  ));

test("deleting the derived index and asking again gives the same answers", () =>
  withHarness(
    async (h) => {
      await h.call("vocabulary.concept.bind", {
        libraryId: "thesis",
        preferredLabel: "Mesh",
        forms: ["meshe", "solver"],
      });
      const concept = (await h.call("vocabulary.concepts.list", { libraryId: "thesis" }))
        .concepts[0];
      assert.ok(concept);
      cite(h, "a.txt", `term thesis ${concept.id}`);
      const ask = async () => ({
        list: await h.call("keywords.selection.list", {}),
        rows: (await h.call("keywords.provenance", {})).keywords,
        concepts: await h.call("vocabulary.concepts.list", { libraryId: "thesis" }),
      });
      const before = await ask();
      const file = join(h.fixture.projectDir, ".workbench/project-index.sqlite");
      assert.equal(existsSync(file), true);
      rmSync(file);
      assert.deepEqual(await ask(), before);
      assert.equal(
        before.list.cited.some((c) => c.id === "solver"),
        true,
      );
    },
    { citationScanners: [scanner] },
  ));

test("with nothing in the project that refers to a keyword, nothing is cited", () =>
  withHarness(async (h) => {
    const listed = await h.call("keywords.selection.list", {});
    assert.deepEqual(listed.cited, []);
    const rows = (await h.call("keywords.provenance", {})).keywords;
    assert.equal(rows.length > 0 && rows.every((r) => r.inProject?.cited.length === 0), true);
  }));

test("a note, a map and a manuscript cite through the wikilinks, and the rows say where", () =>
  withHarness(async (h) => {
    await h.call("taxonomy.theme.save", {
      libraryId: "thesis",
      theme: {
        label: "Numerics",
        definition: "d",
        includes: ["meshe", "solver"],
        excludes: ["rain"],
      },
    });
    const themeId = (await h.call("taxonomy.get", { libraryId: "thesis" })).themes.find(
      (t) => t.label === "Numerics",
    )?.id;
    assert.ok(themeId);
    const write = (path: string, text: string) => {
      mkdirSync(join(h.fixture.projectDir, path, ".."), { recursive: true });
      writeFileSync(join(h.fixture.projectDir, path), text);
    };
    write(
      layoutRelative("notes", "a.md"),
      `A note on [[theme:thesis/${themeId}]] and [[kw:nowhere/x]].`,
    );
    write(
      "maps/m.canvas",
      JSON.stringify({ nodes: [{ id: "n", type: "text", text: "[[kw:thesis/meshe]]" }] }),
    );
    write("paper/main.tex", "We use [[kw:thesis/solver]].\n");
    const listed = await h.call("keywords.selection.list", {});
    const where = (id: string) =>
      listed.cited.find((c) => c.kind === "keyword" && c.id === id)?.cited.map((p) => p.path);
    assert.deepEqual(where("meshe"), [layoutRelative("notes", "a.md"), "maps/m.canvas"]);
    assert.deepEqual(where("solver"), [layoutRelative("notes", "a.md"), "paper/main.tex"]);
    assert.equal(where("rain"), undefined);
    const rows = (await h.call("keywords.provenance", {})).keywords;
    const row = rows.find((r) => r.normalForm === "meshe");
    assert.deepEqual(
      row?.inProject?.cited.map((p) => [p.kind, p.path]),
      [
        ["note", layoutRelative("notes", "a.md")],
        ["map", "maps/m.canvas"],
      ],
    );
  }));
