import assert from "node:assert/strict";
import { test } from "node:test";
import { admitImport, ingestBibtex, LibraryCatalog, loadLibraryState } from "@kinquiria/library";
import { errorOf, withHarness } from "./test-support.js";

async function seed(root: string, bibtex: string, containerTypes: readonly string[]) {
  const parsed = ingestBibtex(bibtex);
  const result = await admitImport({
    root,
    importId: "I-0099",
    format: "bibtex",
    adapterVersion: parsed.adapterVersion,
    payloadHash: parsed.payloadHash,
    entries: parsed.entries.map((entry, i) => ({
      ...entry,
      fields: {
        ...entry.fields,
        ...(containerTypes[i] === undefined ? {} : { sourceType: containerTypes[i] }),
      },
    })),
    state: loadLibraryState(root),
    actor: { id: "test" },
    ts: "2026-10-26T00:00:00Z",
  });
  assert.equal(result.accepted, true, JSON.stringify(result.problems));
}

const TYPED = `@article{a,title={Typed mesh journal},doi={10.5555/typed.a}}
@book{b,title={Typed mesh book},doi={10.5555/typed.b}}
@article{c,title={Typed waves journal},doi={10.5555/typed.c}}`;

test("document kind filtering composes with library, text and pagination and matches bibliometrics", () =>
  withHarness(async ({ call, fixture }) => {
    await seed(fixture.thesisRoot, TYPED, ["journal", "book", "repository"]);
    const before = LibraryCatalog.open(fixture.thesisRoot).snapshot();
    const page = await call("library.sources", {
      libraryId: "thesis",
      workKind: "book",
      filter: "mesh",
      limit: 1,
    } as never);
    assert.equal(page.total, 1);
    assert.deepEqual(
      page.rows.map((r) => r.title),
      ["Typed mesh book"],
    );
    const summary = await call("library.bibliometrics", { libraryId: "thesis" });
    assert.deepEqual(
      summary.byKind.rows.map(({ key, count }) => [key, count]),
      [
        ["article", 14],
        ["book", 1],
      ],
    );
    for (const { key, count } of summary.byKind.rows) {
      assert.equal(
        (await call("library.sources", { libraryId: "thesis", workKind: key } as never)).total,
        count,
      );
    }
    assert.equal(
      (await call("library.sources", { libraryId: "lab-shared", workKind: "book" } as never)).total,
      0,
    );
    const typed = await call("library.sources", {
      workKind: "article",
      offset: 12,
      limit: 2,
    } as never);
    assert.equal(typed.total, 20);
    assert.deepEqual(
      typed.rows.map((r) => r.title),
      ["Typed mesh journal", "Typed waves journal"],
    );
    assert.equal(LibraryCatalog.open(fixture.thesisRoot).snapshot(), before);
  }));

test("forty journal articles hosted by journals and repositories remain one document kind", () =>
  withHarness(async ({ call, fixture }) => {
    await seed(
      fixture.thesisRoot,
      Array.from(
        { length: 28 },
        (_, i) => `@article{a${i},title={Hosted article ${i}},doi={10.5555/hosted.${i}}}`,
      ).join("\n"),
      Array.from({ length: 28 }, (_, i) => (i < 22 ? "journal" : "repository")),
    );
    const summary = await call("library.bibliometrics", { libraryId: "thesis" });
    assert.deepEqual(
      summary.byKind.rows.map(({ key, count }) => [key, count]),
      [["article", 40]],
    );
    const filtered = await call("library.sources", {
      libraryId: "thesis",
      workKind: "article",
    } as never);
    assert.equal(filtered.total, 40);
    assert.equal(filtered.rows.length, 40);
    assert.equal(
      (await call("library.sources", { libraryId: "thesis", workKind: "repository" } as never))
        .total,
      0,
    );
  }));

test("document kind validation refuses malformed and obsolete params without writes or change events", () =>
  withHarness(async ({ raw, fixture, events }) => {
    const before = LibraryCatalog.open(fixture.thesisRoot).snapshot();
    for (const workKind of ["", "  ", 3, [], null]) {
      const error = errorOf(await raw("library.sources", { workKind }));
      assert.equal(error.code, "invalid_params");
      assert.equal(error.message, "params.workKind: expected a non-empty string");
    }
    for (const key of ["sourceType", "includeSourceTypes"]) {
      const error = errorOf(await raw("library.sources", { [key]: "journal" }));
      assert.equal(error.code, "invalid_params");
      assert.equal(error.message, `params.${key}: unknown field`);
    }
    assert.equal(LibraryCatalog.open(fixture.thesisRoot).snapshot(), before);
    assert.deepEqual(
      events.filter((event) => event.event === "library.changed"),
      [],
    );
  }));

test("unfiltered sources retain path order, search, keyword opt-in and pagination", () =>
  withHarness(async ({ call }) => {
    const all = await call("library.sources", {});
    assert.equal(all.total, 18);
    assert.equal(all.rows[0]?.qualifiedRef, "thesis:S-0001");
    assert.equal(all.rows[12]?.qualifiedRef, "lab-shared:S-0001");
    assert.equal((await call("library.sources", { libraryId: "lab-shared" })).total, 6);
    const page = await call("library.sources", {
      filter: "GALERKIN",
      offset: 1,
      limit: 1,
      includeKeywords: true,
    });
    assert.equal(page.total, 2);
    assert.equal(page.rows[0]?.qualifiedRef, "lab-shared:S-0002");
    assert.ok(Array.isArray(page.rows[0]?.keywords));
  }));
