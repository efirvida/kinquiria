/** ADR-0038: the vocabulary belongs to the library. Storage, scoping, read-only and the own-keywords rule. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readProject, writeProject } from "@kinquiria/harness";
import { errorOf, type Harness, withHarness } from "./test-support.js";

/** The fixture path is thesis (writable) then lab-shared (read-only); this makes the second writable too. */
function openLab({ fixture }: Harness): void {
  const descriptor = readProject(fixture.projectDir);
  assert.ok(descriptor?.libraries);
  writeProject(fixture.projectDir, {
    ...descriptor,
    libraries: descriptor.libraries.map((library) =>
      library.id === "lab-shared" ? { ...library, read_only: false } : library,
    ),
  });
}

const concepts = (root: string) => join(root, "vocabulary", "concepts.jsonl");

test("a preferred term is written inside the library it names, and read from there", () =>
  withHarness(async (h) => {
    const bound = await h.call("vocabulary.concept.bind", {
      libraryId: "thesis",
      preferredLabel: "Mesh",
      forms: ["meshe", "solver"],
    });
    assert.equal(bound.created, true);
    assert.equal(existsSync(concepts(h.fixture.thesisRoot)), true);
    assert.equal(existsSync(join(h.fixture.projectDir, "vocabulary")), false);
    const listed = await h.call("vocabulary.concepts.list", { libraryId: "thesis" });
    assert.deepEqual(
      listed.concepts.map((c) => c.id),
      [bound.conceptId],
    );
    assert.equal(listed.libraryId, "thesis");
  }));

test("two libraries keep separate vocabularies", () =>
  withHarness(async (h) => {
    openLab(h);
    await h.call("keywords.manual.create", { libraryId: "lab-shared", label: "Crack growth" });
    await h.call("keywords.manual.create", { libraryId: "lab-shared", label: "Fatigue crack" });
    await h.call("vocabulary.concept.bind", {
      libraryId: "lab-shared",
      preferredLabel: "Cracks",
      forms: ["crack growth", "fatigue crack"],
    });
    await h.call("vocabulary.concept.bind", {
      libraryId: "thesis",
      preferredLabel: "Mesh",
      forms: ["meshe", "solver"],
    });
    const lab = await h.call("vocabulary.concepts.list", { libraryId: "lab-shared" });
    const thesis = await h.call("vocabulary.concepts.list", { libraryId: "thesis" });
    assert.deepEqual(
      lab.concepts.map((c) => c.preferredLabel),
      ["Cracks"],
    );
    assert.deepEqual(
      thesis.concepts.map((c) => c.preferredLabel),
      ["Mesh"],
    );
    assert.equal(existsSync(concepts(h.fixture.labRoot)), true);
    assert.equal(existsSync(concepts(h.fixture.thesisRoot)), true);

    // "All libraries": each keyword says which library it belongs to.
    const all = (await h.call("keywords.provenance", {})).keywords;
    const lib = (form: string) => all.find((row) => row.normalForm === form)?.libraryId;
    assert.equal(lib("meshe"), "thesis");
    assert.equal(lib("crack growth"), "lab-shared");
    assert.equal(
      (await h.call("keywords.provenance", { libraryId: "thesis" })).keywords.every(
        (row) => row.libraryId === "thesis",
      ),
      true,
    );
    // A manual keyword of one library is not a keyword of the other.
    assert.equal(
      (await h.call("keywords.manual.check", { libraryId: "thesis", label: "Crack growth" }))
        .available,
      true,
    );
  }));

test("without a library id the project's destination library is used for reads and writes", () =>
  withHarness(async (h) => {
    const bound = await h.call("vocabulary.concept.bind", {
      preferredLabel: "Mesh",
      forms: ["meshe", "solver"],
    });
    assert.equal(existsSync(concepts(h.fixture.thesisRoot)), true);
    assert.equal(existsSync(concepts(h.fixture.labRoot)), false);
    assert.equal(existsSync(join(h.fixture.projectDir, "vocabulary")), false);
    const plain = await h.call("vocabulary.concepts.list", {});
    assert.deepEqual(
      plain.concepts.map((c) => c.id),
      [bound.conceptId],
    );
    assert.equal(plain.libraryId, "thesis");
    assert.deepEqual(
      (await h.call("vocabulary.concepts.list", { libraryId: "lab-shared" })).concepts,
      [],
    );
    // Old project files are not read any more.
    assert.equal(
      readFileSync(concepts(h.fixture.thesisRoot), "utf8").includes("concept.bound"),
      true,
    );
  }));

test("a read-only library can be read but every vocabulary write is refused by name", () =>
  withHarness(async (h) => {
    assert.deepEqual(
      (await h.call("vocabulary.concepts.list", { libraryId: "lab-shared" })).concepts,
      [],
    );
    await h.call("taxonomy.get", { libraryId: "lab-shared" });
    await h.call("vocabulary.proposals.list", { libraryId: "lab-shared" });
    await h.call("keywords.provenance", { libraryId: "lab-shared" });
    const writes: [string, unknown][] = [
      [
        "vocabulary.concept.bind",
        { libraryId: "lab-shared", preferredLabel: "x", forms: ["a", "b"] },
      ],
      ["vocabulary.concept.unbind", { libraryId: "lab-shared", conceptId: "C-0001", form: "a" }],
      [
        "vocabulary.concept.rename",
        { libraryId: "lab-shared", conceptId: "C-0001", preferredLabel: "y" },
      ],
      ["vocabulary.proposals.generate", { libraryId: "lab-shared" }],
      ["vocabulary.proposal.accept", { libraryId: "lab-shared", proposalId: "P-0001" }],
      ["vocabulary.proposal.reject", { libraryId: "lab-shared", proposalId: "P-0001" }],
      ["vocabulary.proposal.split", { libraryId: "lab-shared", proposalId: "P-0001" }],
      ["taxonomy.theme.save", { libraryId: "lab-shared", theme: { label: "T", definition: "d" } }],
      ["taxonomy.assign.run", { libraryId: "lab-shared" }],
      ["keywords.manual.create", { libraryId: "lab-shared", label: "New one" }],
    ];
    for (const [method, params] of writes) {
      const error = errorOf(await h.raw(method, params));
      assert.equal(error.code, "read_only_library", method);
      assert.match(error.message, /lab-shared/, method);
    }
    assert.equal(existsSync(join(h.fixture.labRoot, "vocabulary")), false);
  }));

test("a preferred term groups keywords of its own library only", () =>
  withHarness(async (h) => {
    openLab(h);
    await h.call("keywords.manual.create", { libraryId: "lab-shared", label: "Crack growth" });
    const error = errorOf(
      await h.raw("vocabulary.concept.bind", {
        libraryId: "thesis",
        preferredLabel: "Mixed",
        forms: ["meshe", "crack growth"],
      }),
    );
    assert.equal(error.code, "keyword_not_in_library");
    assert.match(error.message, /crack growth/);
    assert.match(error.message, /thesis/);
    assert.equal(existsSync(concepts(h.fixture.thesisRoot)), false);
  }));

test("a taxonomy lives in its library too", () =>
  withHarness(async (h) => {
    openLab(h);
    await h.call("taxonomy.theme.save", {
      libraryId: "lab-shared",
      theme: { label: "Cracks", definition: "About cracks", includes: [], excludes: [] },
    });
    assert.equal(existsSync(join(h.fixture.labRoot, "vocabulary", "taxonomy.jsonl")), true);
    assert.equal(existsSync(join(h.fixture.thesisRoot, "vocabulary", "taxonomy.jsonl")), false);
    assert.equal(
      (await h.call("taxonomy.get", { libraryId: "lab-shared" })).themes.some(
        (t) => t.label === "Cracks",
      ),
      true,
    );
    assert.equal(
      (await h.call("taxonomy.get", { libraryId: "thesis" })).themes.some(
        (t) => t.label === "Cracks",
      ),
      false,
    );
  }));

test("an unknown library is not found", () =>
  withHarness(async (h) => {
    assert.equal(
      errorOf(await h.raw("vocabulary.concepts.list", { libraryId: "nowhere" })).code,
      "not_found",
    );
  }));
