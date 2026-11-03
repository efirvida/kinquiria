/**
 * Editing a reference already in a library (ADR-0057, T81). A person's edit is a new assertion on top
 * of what a provider or the file said; the original stays readable and the edited value wins in every read.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { listKeywordAssertions } from "@kinquiria/harness";
import type { Methods } from "./methods.js";
import type { Harness } from "./test-support.js";
import { errorOf, withHarness } from "./test-support.js";

const rootOf = async (call: Harness["call"], id: string): Promise<string> => {
  const found = (await call("library.libraries", {})).path.find((x) => x.id === id);
  assert.ok(found?.root, `library ${id} has a root`);
  return found.root;
};

const rowOf = async (call: Harness["call"], ref: string) => {
  const { rows } = await call("library.sources", { includeKeywords: true, limit: 100 });
  const row = rows.find((x) => x.qualifiedRef === ref);
  assert.ok(row, ref);
  return row;
};

test("editing a title and adding volume and pages is a person's assertion shown everywhere", () =>
  withHarness(async ({ call, events }) => {
    const before = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    assert.equal(before.metadata.typed, undefined);
    const edited = await call("library.source.edit", {
      qualifiedRef: "thesis:S-0001",
      fields: {
        title: "Adaptive meshes, revised",
        volume: "12",
        pages: "101-120",
        publisher: "Springer",
      },
    });
    assert.equal(edited.metadata.title, "Adaptive meshes, revised");
    assert.equal(edited.metadata.volume, "12");
    assert.equal(edited.metadata.pages, "101-120");
    assert.equal(edited.metadata.publisher, "Springer");
    assert.deepEqual(edited.metadata.typed?.fields, ["pages", "publisher", "title", "volume"]);
    assert.equal(edited.metadata.typed?.by, "person");
    assert.match(edited.metadata.typed?.actor ?? "", /^human:/);
    // The table reads the same value and the same marks, and so does a free-text filter.
    const row = await rowOf(call, "thesis:S-0001");
    assert.equal(row.title, "Adaptive meshes, revised");
    assert.deepEqual(row.typed?.fields, ["pages", "publisher", "title", "volume"]);
    const found = await call("library.sources", { filter: "revised" });
    assert.deepEqual(
      found.rows.map((x) => x.qualifiedRef),
      ["thesis:S-0001"],
    );
    // What nobody edited is untouched.
    assert.equal(edited.metadata.year, before.metadata.year);
    assert.deepEqual(edited.metadata.authors, before.metadata.authors);
    assert.ok(events.some((e) => e.event === "library.changed"));
  }));

test("clearing a field is explicit: an empty value is refused, clear removes it and the history keeps it", () =>
  withHarness(async ({ call, raw }) => {
    const ref = "thesis:S-0005";
    const before = await call("library.source", { qualifiedRef: ref });
    const abstract = before.metadata.abstract;
    assert.ok(abstract, "the fixture source has an abstract");
    const empty = errorOf(
      await raw("library.source.edit", { qualifiedRef: ref, fields: { abstract: "" } }),
    );
    assert.equal(empty.code, "invalid_params");
    assert.match(empty.message, /clear it explicitly/);
    const both = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: ref,
        fields: { abstract: "x" },
        clear: ["abstract"],
      }),
    );
    assert.equal(both.code, "invalid_params");
    const title = errorOf(
      await raw("library.source.edit", { qualifiedRef: ref, fields: {}, clear: ["title"] }),
    );
    assert.equal(title.code, "invalid_params");
    assert.equal((await call("library.source", { qualifiedRef: ref })).metadata.abstract, abstract);

    const cleared = await call("library.source.edit", {
      qualifiedRef: ref,
      fields: {},
      clear: ["abstract"],
    });
    assert.equal(cleared.metadata.abstract, undefined);
    assert.deepEqual(cleared.metadata.typed?.fields, ["abstract"]);
    const { entries } = await call("library.source.history", { qualifiedRef: ref });
    assert.equal(entries.length, 1);
    assert.deepEqual(
      { field: entries[0]?.field, from: entries[0]?.from, to: entries[0]?.to },
      { field: "abstract", from: abstract, to: null },
    );
    // Typing it again brings it back, and the history keeps both steps.
    const again = await call("library.source.edit", { qualifiedRef: ref, fields: { abstract } });
    assert.equal(again.metadata.abstract, abstract);
    assert.equal(again.metadata.typed, undefined, "back to what the file said is not typed");
  }));

test("a clear field the record lacks and a no-op edit write nothing", () =>
  withHarness(async ({ call, events }) => {
    const ref = "thesis:S-0002";
    const same = (await call("library.source", { qualifiedRef: ref })).metadata.title;
    const count = events.filter((e) => e.event === "library.changed").length;
    await call("library.source.edit", {
      qualifiedRef: ref,
      fields: { title: same },
      clear: ["volume"],
    });
    assert.deepEqual((await call("library.source.history", { qualifiedRef: ref })).entries, []);
    assert.equal(events.filter((e) => e.event === "library.changed").length, count);
  }));

test("a DOI that another source of the path holds is refused, naming it; the source's own DOI is not a collision", () =>
  withHarness(async ({ call, raw }) => {
    const refused = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: "thesis:S-0002",
        fields: { doi: "10.5555/thesis.1" },
      }),
    );
    assert.equal(refused.code, "duplicate");
    assert.match(refused.message, /DOI 10\.5555\/thesis\.1 already belongs to .* as thesis:S-0001/);
    assert.deepEqual(
      (await call("library.source.history", { qualifiedRef: "thesis:S-0002" })).entries,
      [],
    );
    const bad = errorOf(
      await raw("library.source.edit", { qualifiedRef: "thesis:S-0002", fields: { doi: "nope" } }),
    );
    assert.equal(bad.code, "invalid_params");
    // Typing a prefixed form of its own DOI changes nothing and collides with nothing.
    const own = await call("library.source.edit", {
      qualifiedRef: "thesis:S-0002",
      fields: { doi: "https://doi.org/10.5555/thesis.2" },
    });
    assert.equal(own.metadata.doi, "10.5555/thesis.2");
    // A free DOI is taken, normalized, and marked typed.
    const free = await call("library.source.edit", {
      qualifiedRef: "thesis:S-0002",
      fields: { doi: "10.9999/Fresh.1" },
    });
    assert.equal(free.metadata.doi, "10.9999/fresh.1");
    assert.deepEqual(free.metadata.typed?.fields, ["doi"]);
    // The edited DOI is now the source's own: another source cannot take it.
    const second = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: "thesis:S-0003",
        fields: { doi: "10.9999/fresh.1" },
      }),
    );
    assert.equal(second.code, "duplicate");
    assert.match(second.message, /already belongs to .* as thesis:S-0002/);
  }));

test("a read-only library refuses the edit with the reason in words and writes nothing", () =>
  withHarness(async ({ call, raw }) => {
    const refused = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: "lab-shared:S-0001",
        fields: { title: "Mine" },
      }),
    );
    assert.equal(refused.code, "read_only_library");
    assert.match(refused.message, /read-only/);
    assert.match(refused.message, /Copy the reference/);
    assert.equal(
      existsSync(join(await rootOf(call, "lab-shared"), "library", "source-edits")),
      false,
    );
    assert.equal(
      errorOf(await raw("library.source.edit", { qualifiedRef: "thesis:S-9999", fields: {} })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("library.source.edit", { qualifiedRef: "nonsense", fields: {} })).code,
      "invalid_params",
    );
  }));

test("the original stays on disk and in the history; two edits of one source keep both entries", () =>
  withHarness(async ({ call }) => {
    const ref = "thesis:S-0001";
    const root = await rootOf(call, "thesis");
    const sourceFile = join(root, "library", "sources", "S-0001.json");
    const original = readFileSync(sourceFile, "utf8");
    const originalTitle = (await call("library.source", { qualifiedRef: ref })).metadata.title;
    await call("library.source.edit", { qualifiedRef: ref, fields: { title: "First edit" } });
    await call("library.source.edit", {
      qualifiedRef: ref,
      fields: { title: "Second edit", year: "2001" },
    });
    assert.equal(
      readFileSync(sourceFile, "utf8"),
      original,
      "the imported record is never rewritten",
    );
    const { entries } = await call("library.source.history", { qualifiedRef: ref });
    assert.deepEqual(
      entries.map((x) => [x.field, x.from, x.to]),
      [
        ["title", originalTitle, "First edit"],
        ["title", "First edit", "Second edit"],
        ["year", "2019", "2001"],
      ],
    );
    assert.deepEqual(new Set(entries.map((x) => x.editId)), new Set(["SE-0001", "SE-0002"]));
    assert.ok(
      entries.every((x) => x.actor.startsWith("human:") && x.at === "2026-10-25T12:00:00.000Z"),
    );
    assert.ok(existsSync(join(root, "library", "source-edits", "SE-0002.json")));
    // The latest value wins; editing back to the original is no longer typed.
    await call("library.source.edit", {
      qualifiedRef: ref,
      fields: { title: originalTitle, year: "2019" },
    });
    const back = await call("library.source", { qualifiedRef: ref });
    assert.equal(back.metadata.typed, undefined);
    assert.equal((await call("library.source.history", { qualifiedRef: ref })).entries.length, 5);
  }));

test("the edit survives a restart", () =>
  withHarness(async ({ call, fixture }) => {
    await call("library.source.edit", {
      qualifiedRef: "thesis:S-0001",
      fields: {
        title: "Kept after restart",
        isbn: "978-3-16-148410-0",
        url: "https://example.org/paper",
      },
    });
    const { createWorkbenchServer } = await import("./server.js");
    const { fakePackages, NOW } = await import("./test-support.js");
    const { join: joinPath } = await import("node:path");
    const second = createWorkbenchServer({
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      env: {},
      credentialsPath: joinPath(fixture.projectDir, "..", "user-secrets", "credentials.json"),
      now: () => NOW,
      packages: fakePackages(),
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      subscriptions: {
        signIn: async () => {},
        signedIn: async () => true,
        signOut: async () => {},
      },
    });
    try {
      const response = await second.handle({
        id: "restart",
        method: "library.source",
        params: { qualifiedRef: "thesis:S-0001" },
      });
      if (!response.ok) throw new Error(JSON.stringify(response));
      const result = response.result as Methods["library.source"]["result"];
      assert.equal(result.metadata.title, "Kept after restart");
      assert.equal(result.metadata.typed?.fields.join(","), "isbn,title,url");
      assert.ok(
        result.metadata.identifiers.some(
          (x: { scheme: string; value: string }) =>
            x.scheme === "isbn" && x.value === "9783161484100",
        ),
      );
    } finally {
      await second.close();
    }
  }));

test("a keyword a person types stays a declared label: added as manual, never removed, the index agrees", () =>
  withHarness(async ({ call, raw }) => {
    const ref = "thesis:S-0005";
    const root = await rootOf(call, "thesis");
    const before = await call("library.source", { qualifiedRef: ref });
    const edited = await call("library.source.edit", {
      qualifiedRef: ref,
      fields: { keywords: ["Crack Growth", "crack-growth"] },
    });
    assert.deepEqual(edited.metadata.keywords, [...before.metadata.keywords, "Crack Growth"]);
    assert.deepEqual(edited.metadata.typed?.fields, ["keywords"]);
    assert.equal(edited.metadata.typed?.actor.startsWith("human:"), true);
    assert.deepEqual(
      listKeywordAssertions(root).map((x) => [x.origin, x.form, x.refs]),
      [["manual", "crack growth", [ref]]],
    );
    // The Keywords view counts it once, as manual.
    const row = (await call("keywords.provenance", { libraryId: "thesis" })).keywords.find(
      (k) => k.normalForm === "crack growth",
    );
    assert.equal(row?.manual, 1);
    assert.equal(row?.extracted, 0);
    // The same keyword typed again is refused naming it (this reference already has it); nothing is written.
    const twice = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: ref,
        fields: { keywords: ["crack growth"] },
      }),
    );
    assert.equal(twice.code, "duplicate_keyword");
    assert.match(twice.message, /crack growth/);
    assert.equal(listKeywordAssertions(root).length, 1);
    // The table row lists the declared labels only: the Keywords view counts them as extracted.
    assert.equal((await rowOf(call, ref)).keywords?.includes("Crack Growth"), false);
    // Removing a keyword is not an edit: it is not even a field that can be cleared.
    assert.equal(
      errorOf(
        await raw("library.source.edit", { qualifiedRef: ref, fields: {}, clear: ["keywords"] }),
      ).code,
      "invalid_params",
    );
  }));

test("edited year, venue, kind and authors reach the table, the detail and the bibliometrics", () =>
  withHarness(async ({ call }) => {
    const ref = "thesis:S-0001";
    const year = (table: Methods["library.bibliometrics"]["result"]) =>
      JSON.stringify(table.byYear);
    const before = await call("library.bibliometrics", { libraryId: "thesis" });
    assert.match(year(before), /2019/);
    const edited = await call("library.source.edit", {
      qualifiedRef: ref,
      fields: {
        year: "1999",
        container: "Journal of Edits",
        entryType: "book",
        authors: ["Ada Lovelace", "New Coauthor"],
      },
    });
    assert.equal(edited.metadata.year, 1999);
    assert.equal(edited.metadata.venue, "Journal of Edits");
    assert.equal(edited.metadata.workKind, "book");
    assert.deepEqual(edited.metadata.authors, ["Ada Lovelace", "New Coauthor"]);
    const row = await rowOf(call, ref);
    assert.equal(row.year, 1999);
    assert.equal(row.venue, "Journal of Edits");
    assert.equal(row.workKind, "book");
    assert.equal(row.firstAuthor, "Ada Lovelace");
    const kind = await call("library.sources", { workKind: "book" });
    assert.ok(kind.rows.some((x) => x.qualifiedRef === ref));
    const after = await call("library.bibliometrics", { libraryId: "thesis" });
    assert.match(year(after), /1999/);
    assert.equal(/New Coauthor/.test(JSON.stringify(after.byAuthor)), true);
    // The original venue and year are still readable in the history.
    const { entries } = await call("library.source.history", { qualifiedRef: ref });
    assert.deepEqual(
      entries
        .filter((x) => x.field === "year" || x.field === "container")
        .map((x) => [x.field, x.from, x.to]),
      [
        ["year", "2019", "1999"],
        ["container", "Journal of Meshes", "Journal of Edits"],
      ],
    );
  }));

test("an ISSN a person types outranks the providers' and a cleared one disappears", () =>
  withHarness(async ({ call }) => {
    const ref = "thesis:S-0001";
    const typed = await call("library.source.edit", {
      qualifiedRef: ref,
      fields: { issn: "0378-5955" },
    });
    assert.equal(typed.metadata.issn, "0378-5955");
    assert.equal((await rowOf(call, ref)).issn, "0378-5955");
    const cleared = await call("library.source.edit", {
      qualifiedRef: ref,
      fields: {},
      clear: ["issn"],
    });
    assert.equal(cleared.metadata.issn, undefined);
    assert.equal((await rowOf(call, ref)).issn, undefined);
  }));

const keywordRow = async (call: Harness["call"], form: string) =>
  (await call("keywords.provenance", { libraryId: "thesis" })).keywords.find(
    (k) => k.normalForm === form,
  );

test("a keyword the library already holds attaches to this reference as a manual assertion", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const ref = "thesis:S-0005";
    const root = await rootOf(call, "thesis");
    const before = await keywordRow(call, "meshe");
    assert.equal(before?.extracted, 4);
    const edited = await call("library.source.edit", {
      qualifiedRef: ref,
      fields: { keywords: ["Meshes"] },
    });
    assert.ok(edited.metadata.keywords.includes("Meshes"));
    assert.deepEqual(edited.metadata.typed?.fields, ["keywords"]);
    // One row, counted once more, as manual; the declared sources keep their extracted count.
    const rows = (await call("keywords.provenance", { libraryId: "thesis" })).keywords.filter(
      (k) => k.normalForm === "meshe",
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.extracted, 4);
    assert.equal(rows[0]?.manual, 1);
    assert.equal(rows[0]?.documentCount, 5);
    assert.deepEqual(
      listKeywordAssertions(root).map((x) => [x.origin, x.form, x.refs]),
      [["manual", "meshe", [ref]]],
    );
    // A second reference can take it too; the form keeps being one row.
    await call("library.source.edit", {
      qualifiedRef: "thesis:S-0006",
      fields: { keywords: ["meshes"] },
    });
    const two = await keywordRow(call, "meshe");
    assert.equal(two?.manual, 2);
    assert.equal(two?.documentCount, 6);
    // Attaching it again to the same reference is refused naming it, and nothing else is written.
    const again = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: ref,
        fields: { keywords: ["Meshes"], title: "Not written" },
      }),
    );
    assert.equal(again.code, "duplicate_keyword");
    assert.match(again.message, /meshe/);
    assert.equal(
      (await call("library.source", { qualifiedRef: ref })).metadata.title,
      (await call("library.source", { qualifiedRef: "thesis:S-0005" })).metadata.title,
    );
    assert.notEqual(
      (await call("library.source", { qualifiedRef: ref })).metadata.title,
      "Not written",
    );
    // A keyword the source declares itself is refused too.
    const declared = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: "thesis:S-0001",
        fields: { keywords: ["solvers"] },
      }),
    );
    assert.equal(declared.code, "duplicate_keyword");
    // A request with one new keyword and one this reference has is rejected whole: nothing is written.
    const mixed = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: ref,
        fields: { keywords: ["Brand New", "meshes"] },
      }),
    );
    assert.equal(mixed.code, "duplicate_keyword");
    assert.equal(
      listKeywordAssertions(root).some((x) => x.form === "brand new"),
      false,
    );
    // It survives a restart, in the detail and in the counts.
    const { createWorkbenchServer } = await import("./server.js");
    const { fakePackages, NOW } = await import("./test-support.js");
    const second = createWorkbenchServer({
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      env: {},
      credentialsPath: join(fixture.projectDir, "..", "user-secrets", "credentials.json"),
      now: () => NOW,
      packages: fakePackages(),
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      subscriptions: {
        signIn: async () => {},
        signedIn: async () => true,
        signOut: async () => {},
      },
    });
    try {
      const detail = await second.handle({
        id: "d",
        method: "library.source",
        params: { qualifiedRef: ref },
      });
      if (!detail.ok) throw new Error(JSON.stringify(detail));
      assert.ok(
        (detail.result as Methods["library.source"]["result"]).metadata.keywords.includes("Meshes"),
      );
      const prov = await second.handle({
        id: "p",
        method: "keywords.provenance",
        params: { libraryId: "thesis" },
      });
      if (!prov.ok) throw new Error(JSON.stringify(prov));
      const row = (prov.result as Methods["keywords.provenance"]["result"]).keywords.find(
        (k) => k.normalForm === "meshe",
      );
      assert.equal(row?.manual, 2);
    } finally {
      await second.close();
    }
  }));

test("attaching a variant of a preferred term, and a keyword another person asserted, resolves to the same normal form", () =>
  withHarness(async ({ call }) => {
    const root = await rootOf(call, "thesis");
    const bound = await call("vocabulary.concept.bind", {
      preferredLabel: "Numerical methods",
      forms: ["meshe", "solver"],
    });
    await call("keywords.manual.create", {
      libraryId: "thesis",
      label: "Crack Growth",
      refs: ["thesis:S-0006"],
    });
    // Another person's manual assertion: a second reference takes the same keyword.
    await call("library.source.edit", {
      qualifiedRef: "thesis:S-0005",
      fields: { keywords: ["crack growth", "Solvers"] },
    });
    const rows = (await call("keywords.provenance", { libraryId: "thesis" })).keywords;
    assert.equal(rows.filter((k) => k.normalForm === "crack growth").length, 1);
    assert.equal(rows.find((k) => k.normalForm === "crack growth")?.manual, 2);
    assert.equal(rows.find((k) => k.normalForm === "solver")?.manual, 1);
    const term = (await call("vocabulary.concepts.list", { libraryId: "thesis" })).concepts.find(
      (c) => c.id === bound.conceptId,
    );
    assert.deepEqual(term?.forms, ["meshe", "solver"]);
    assert.equal(listKeywordAssertions(root).filter((x) => x.form === "solver").length, 1);
    // A new keyword still works in the same request.
    const created = await call("library.source.edit", {
      qualifiedRef: "thesis:S-0007",
      fields: { keywords: ["Totally New", "Meshes"] },
    });
    assert.deepEqual(created.metadata.keywords.slice(-2), ["Totally New", "Meshes"]);
  }));

test("a read-only library still refuses an attached keyword", () =>
  withHarness(async ({ raw }) => {
    const refused = errorOf(
      await raw("library.source.edit", {
        qualifiedRef: "lab-shared:S-0001",
        fields: { keywords: ["Meshes"] },
      }),
    );
    assert.equal(refused.code, "read_only_library");
  }));
