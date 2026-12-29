import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { readTaxonomy } from "@kinquiria/harness";
import { loadCatalogState } from "@kinquiria/library";
import { errorOf, withHarness } from "./test-support.js";

test("a library is exported as one file, and who opens it can work with it", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const folder = join(fixture.projectDir, "out");
    mkdirSync(folder);
    const holds = await call("library.file.read", { libraryId: "thesis" });
    assert.ok(holds.references > 0 && holds.all.count >= holds.open.count);
    const { themeId } = await call("taxonomy.theme.save", {
      theme: { label: "Fracture", definition: "Cracks" },
      libraryId: "thesis",
    });
    await call("taxonomy.assign.add", { themeId, ref: "thesis:S-0001" });
    const made = await call("library.file.make", { libraryId: "thesis", folder, articles: "all" });
    assert.equal(basename(made.path), "thesis.kqlibrary");
    assert.equal(made.references, holds.references);
    assert.equal(made.articles, holds.all.count);
    // What is there is not written over, and nothing half-made stays.
    const second = await call("library.file.make", {
      libraryId: "thesis",
      folder,
      articles: "none",
    });
    assert.equal(basename(second.path), "thesis (2).kqlibrary");
    assert.deepEqual(readdirSync(folder).sort(), ["thesis (2).kqlibrary", "thesis.kqlibrary"]);

    const says = await call("library.file.look", { file: made.path });
    assert.deepEqual(says, {
      name: "Thesis",
      references: holds.references,
      articles: holds.all.count,
      known: true,
    });
    const opened = await call("library.file.open", { file: made.path });
    assert.deepEqual([opened.id, opened.name], ["thesis-2", "Thesis (2)"]);
    assert.deepEqual(loadCatalogState(opened.root).problems, []);
    const words = readTaxonomy(opened.root);
    assert.ok(words.themes.some(({ label }) => label === "Fracture"));
    assert.deepEqual(
      words.assignments.map(({ ref }) => ref),
      ["thesis-2:S-0001"],
    );
    await call("library.register", { root: opened.root });
    const { path } = await call("library.libraries", {});
    await call("library.path.save", { resolution: [...path.map(({ id }) => id), opened.id] });

    // It is a library as any other: read, corrected, copied from, and its references deleted.
    const mine = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    const theirs = await call("library.source", { qualifiedRef: "thesis-2:S-0001" });
    assert.equal(theirs.metadata.title, mine.metadata.title);
    await call("library.source.edit", {
      qualifiedRef: "thesis-2:S-0001",
      fields: { volume: "99" },
    });
    assert.equal(
      (await call("library.source", { qualifiedRef: "thesis:S-0001" })).metadata.volume,
      mine.metadata.volume,
    );
    const again = await call("library.file.make", {
      libraryId: "thesis-2",
      folder,
      articles: "none",
    });
    assert.equal(again.references, holds.references);
    // Nothing of the work stays beside the libraries.
    assert.deepEqual(
      readdirSync(join(opened.root, "..")).filter((name) => name.startsWith(".opening")),
      [],
    );
    assert.equal(
      errorOf(await raw("library.file.make", { libraryId: "nope", folder, articles: "none" })).code,
      "not_found",
    );
  }));

test("a library that this person does not have keeps its id", () =>
  withHarness(async ({ call, fixture }) => {
    const { path } = await call("library.file.make", {
      libraryId: "lab-shared",
      folder: fixture.projectDir,
      articles: "none",
    });
    await call("library.path.save", { resolution: ["thesis"] });
    await call("library.unregister", { id: "lab-shared" });
    assert.equal((await call("library.file.look", { file: path })).known, false);
    const opened = await call("library.file.open", { file: path });
    assert.deepEqual([opened.id, opened.name], ["lab-shared", "Lab shared"]);
  }));

test("what is not an exported library is refused, and so is a folder that is not there", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const folder = fixture.projectDir;
    const { path } = await call("library.file.make", {
      libraryId: "thesis",
      folder,
      articles: "none",
    });
    const bytes = readFileSync(path);
    const file = join(folder, "other.kqlibrary");
    for (const wrong of [
      Buffer.from("not a zip"),
      bytes.subarray(0, bytes.length - 100),
      Buffer.alloc(0),
    ]) {
      writeFileSync(file, wrong);
      for (const method of ["library.file.look", "library.file.open"] as const) {
        const error = errorOf(await raw(method, { file }));
        assert.equal(error.code, "rejected");
        assert.match(error.message, /not an exported library/);
      }
    }
    // A byte that changed in the middle: the archive says what each file is.
    const changed = Buffer.from(bytes);
    // The first file: its header has 30 bytes and its name.
    const at = 30 + bytes.readUInt16LE(26) + bytes.readUInt16LE(28) + 5;
    changed[at] = (changed[at] ?? 0) ^ 0xff;
    writeFileSync(file, changed);
    assert.equal(errorOf(await raw("library.file.open", { file })).code, "rejected");
    assert.equal(
      errorOf(await raw("library.file.look", { file: join(folder, "none.kqlibrary") })).code,
      "not_found",
    );
    for (const place of [join(folder, "nowhere"), "relative"])
      assert.equal(
        errorOf(
          await raw("library.file.make", { libraryId: "thesis", folder: place, articles: "none" }),
        ).code,
        "not_found",
      );
  }));
