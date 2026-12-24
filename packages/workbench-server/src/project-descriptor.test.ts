import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { createLibrary, registerLibrary } from "@kinquiria/library";
import { createDocumentService } from "./documents.js";
import { MethodError } from "./errors.js";
import { createDescriptorEditor, createDescriptorKeeper } from "./project-descriptor.js";

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), "descriptor-"));
  const registry = join(dir, "user-data", "libraries.json"); // never the project's own libraries.json
  return { dir, registry, keeper: createDescriptorKeeper({ projectDir: dir, registry }) };
};

test("the file appears on first sync and registration never overrides authored selection", () => {
  const { dir, registry, keeper } = setup();
  try {
    assert.equal(keeper.sync(), undefined);
    assert.doesNotMatch(readFileSync(layoutPath(dir, "projectFile"), "utf8"), /thesis/);
    const root = join(dir, "libs", "thesis");
    createLibrary({ root, id: "thesis", name: "Thesis", ts: "2026-10-26T00:00:00Z" });
    registerLibrary({ registry, root });
    assert.equal(keeper.sync(), undefined);
    assert.doesNotMatch(readFileSync(layoutPath(dir, "projectFile"), "utf8"), /id: thesis/);
    assert.match(
      readFileSync(layoutPath(dir, "projectFile"), "utf8"),
      /library_configuration: project-yaml\/1/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a file the person broke is left untouched and the error comes back", () => {
  const { dir, keeper } = setup();
  try {
    const bad = "schema: kinquiria.project/9\nproject:\n  title: x\n";
    mkdirSync(layoutPath(dir, "applicationFolder"), { recursive: true });
    writeFileSync(layoutPath(dir, "projectFile"), bad);
    assert.match(keeper.sync() ?? "", /not supported/);
    assert.equal(readFileSync(layoutPath(dir, "projectFile"), "utf8"), bad);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const WRITTEN = `schema: kinquiria.project/1
# Mine: do not lose it
project:
  title: Blades
  languages: [en, es]
libraries:
  - id: thesis # first
    root: libs/thesis
    description: own papers
conventions:
  notes:
    - SI units
custom: { kept: true }
`;
const editing = (text = WRITTEN) => {
  const { dir } = setup();
  const file = layoutPath(dir, "projectFile");
  mkdirSync(layoutPath(dir, "applicationFolder"), { recursive: true });
  writeFileSync(file, text);
  const editor = createDescriptorEditor({
    projectDir: dir,
    documents: createDocumentService({ projectDir: dir, changed: () => {} }),
    guard: (value) => {
      if (value.includes("sk-1234")) throw new MethodError("rejected", "a key");
    },
    nameOf: (id) => (id === "thesis" ? "My thesis" : undefined),
  });
  return {
    dir,
    file,
    editor,
    read: () => readFileSync(file, "utf8"),
    end: () => rmSync(dir, { recursive: true, force: true }),
  };
};

test("each text of the project is read and saved alone, and the rest of the file stays", async () => {
  const { editor, read, end } = editing();
  try {
    const view = editor.get();
    assert.equal(view.title, "Blades");
    assert.equal(view.languages, "en, es");
    assert.equal(view.notes, "SI units");
    assert.deepEqual(view.libraries, [{ id: "thesis", name: "My thesis", text: "own papers" }]);
    const changes = [
      { field: "title", was: "Blades", text: "Blade fatigue" },
      { field: "description", was: "", text: "Why blades: fail # early\nand how" },
      { field: "notes", was: "SI units", text: "SI units\n\n  B2 is not pooled: ever  \n" },
      { field: "languages", was: "en, es", text: "es" },
      { field: "citationStyle", was: "", text: "APA" },
      { field: "library", library: "thesis", was: "own papers", text: "" },
    ] as const;
    for (const change of changes)
      assert.equal((await editor.set(change)).saved, true, change.field);
    const now = editor.get();
    assert.deepEqual(
      [
        now.title,
        now.description,
        now.notes,
        now.languages,
        now.citationStyle,
        now.libraries[0]?.text,
      ],
      [
        "Blade fatigue",
        "Why blades: fail # early\nand how",
        "SI units\nB2 is not pooled: ever",
        "es",
        "APA",
        "",
      ],
    );
    for (const kept of [
      "# Mine: do not lose it",
      "id: thesis # first",
      "root: libs/thesis",
      "custom: { kept: true }",
    ])
      assert.ok(read().includes(kept), kept);
  } finally {
    end();
  }
});

test("a text changed by hand meanwhile is not written over; another one changed by hand stays", async () => {
  const { editor, file, read, end } = editing();
  try {
    writeFileSync(file, WRITTEN.replace("title: Blades", "title: By hand"));
    const refused = await editor.set({ field: "title", was: "Blades", text: "Mine" });
    assert.equal(refused.saved, false);
    assert.equal(refused.now.title, "By hand");
    assert.match(read(), /title: By hand/);
    // Nobody touched the rules: they are saved, and the title written by hand is kept.
    assert.equal((await editor.set({ field: "notes", was: "SI units", text: "mm" })).saved, true);
    assert.match(read(), /title: By hand/);
    // The person chose theirs, knowing the other.
    assert.equal((await editor.set({ field: "title", was: "By hand", text: "Mine" })).saved, true);
    assert.equal(editor.get().title, "Mine");
  } finally {
    end();
  }
});

test("a file that cannot be read says why and is not written", async () => {
  const bad = "schema: kinquiria.project/1\nproject: [\n";
  const { editor, read, end } = editing(bad);
  try {
    assert.ok(editor.get().problem);
    await assert.rejects(editor.set({ field: "title", was: "", text: "x" }), { code: "rejected" });
    assert.equal(read(), bad);
  } finally {
    end();
  }
});

test("a project keeps a title, takes no key, and says when the agent does not get all of it", async () => {
  const { editor, end } = editing();
  try {
    await assert.rejects(editor.set({ field: "title", was: "Blades", text: " " }), {
      code: "rejected",
    });
    await assert.rejects(editor.set({ field: "notes", was: "SI units", text: "use sk-1234" }), {
      code: "rejected",
    });
    await assert.rejects(editor.set({ field: "library", library: "none", was: "", text: "x" }), {
      code: "not_found",
    });
    assert.equal(editor.get().cut, false);
    const long = await editor.set({ field: "description", was: "", text: "word ".repeat(600) });
    assert.equal(long.now.cut, true);
  } finally {
    end();
  }
});
