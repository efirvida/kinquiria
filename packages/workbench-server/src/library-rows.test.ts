import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient } from "@kinquiria/discovery";
import { LibraryCatalog } from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { seedLedger } from "./ledger-test-fixture.js";
import { retractionOf } from "./library-rows.js";
import { readSought } from "./reference-find.js";
import { errorOf, withHarness } from "./test-support.js";

const refs = (result: { rows: readonly { qualifiedRef: string }[] }) =>
  result.rows.map((row) => row.qualifiedRef);

test("library.sources narrows by year, text state and keyword, and counts what is left", () =>
  withHarness(async ({ call }) => {
    const years = await call("library.sources", {
      libraryId: "thesis",
      yearFrom: 2019,
      yearTo: 2020,
    });
    assert.ok(years.total > 0 && years.total < 12);
    assert.equal(years.rows.length, years.total);
    for (const row of years.rows) assert.ok(row.year === 2019 || row.year === 2020);
    const abstracts = await call("library.sources", {
      libraryId: "thesis",
      searchable: "abstract_only",
    });
    assert.deepEqual(
      refs(abstracts),
      ["S-0005", "S-0006", "S-0007", "S-0008"].map((x) => `thesis:${x}`),
    );
    const meshes = await call("library.sources", { keywords: ["MESHES"] });
    assert.ok(meshes.total > 0);
    assert.ok(refs(meshes).includes("thesis:S-0001"));
    assert.equal((await call("library.sources", { keywords: ["no such keyword"] })).total, 0);
  }));

test("library.sources filters by a preferred term: every variant of it, in its own library only", () =>
  withHarness(async ({ call }) => {
    const [one, other] = ["Scarf repair", "Meshes"];
    await call("keywords.manual.create", { label: one, refs: ["thesis:S-0009"] });
    const of = async (...words: string[]) =>
      refs(await call("library.sources", { libraryId: "thesis", keywords: words }));
    const both = await of(one, other);
    assert.ok(both.length > (await of(one)).length, "the two keywords are on different references");
    const { conceptId } = await call("vocabulary.concept.bind", {
      libraryId: "thesis",
      preferredLabel: one,
      forms: [normalizeKeyword(one), normalizeKeyword(other)],
    });
    const asked = { terms: [{ libraryId: "thesis", id: conceptId }] };
    assert.deepEqual(refs(await call("library.sources", asked)), both);
    // A keyword stands only for itself, and a term that is gone finds nothing.
    assert.ok((await of(one)).length < both.length);
    assert.equal(
      (await call("library.sources", { terms: [{ libraryId: "thesis", id: "C-9999" }] })).total,
      0,
    );
    assert.equal(
      (await call("library.sources", { terms: [{ libraryId: "gone", id: conceptId }] })).total,
      0,
    );
  }));

test("library.sources orders by a column both ways, and a row without the value is always last", () =>
  withHarness(async ({ call, raw }) => {
    for (const order of ["asc", "desc"] as const) {
      const { rows } = await call("library.sources", {
        libraryId: "thesis",
        sort: { by: "year", order },
      });
      const years = rows.map((row) => row.year);
      const stated = years.filter((year): year is number => year !== undefined);
      assert.deepEqual(years.slice(0, stated.length), stated, "the rows with a year come first");
      assert.deepEqual(
        stated,
        [...stated].sort((a, b) => (order === "asc" ? a - b : b - a)),
      );
    }
    const titles = (await call("library.sources", { sort: { by: "title", order: "asc" } })).rows;
    assert.match(titles[0]?.title ?? "", /^A/);
    const files = (
      await call("library.sources", { sort: { by: "files", order: "desc" } })
    ).rows.map((row) => row.attachments.length);
    assert.deepEqual(
      files,
      [...files].sort((a, b) => b - a),
    );
    const texts = (await call("library.sources", { sort: { by: "text", order: "desc" } })).rows;
    const last = texts.findLastIndex((row) => row.searchable === "full_text");
    assert.ok(texts.slice(0, last + 1).every((row) => row.searchable === "full_text"));
    assert.equal(
      errorOf(await raw("library.sources", { sort: { by: "publisher", order: "asc" } })).code,
      "invalid_params",
    );
  }));

test("library.sources says when a reference was added and filters by theme and by enrichment", () =>
  withHarness(async ({ call }) => {
    const { rows } = await call("library.sources", { libraryId: "thesis", limit: 1 });
    assert.match(rows[0]?.added ?? "", /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(
      (await call("library.sources", { libraryId: "thesis", notEnriched: true })).total,
      12,
    );
    assert.equal((await call("library.sources", { retracted: true })).total, 0);
    const { themeId } = await call("taxonomy.theme.save", {
      theme: { label: "Meshes", definition: "How the domain is divided" },
    });
    await call("taxonomy.assign.add", { ref: "thesis:S-0003", themeId });
    const themed = await call("library.sources", { theme: { libraryId: "thesis", themeId } });
    assert.deepEqual(refs(themed), ["thesis:S-0003"]);
  }));

test("library.sources counts claims only when asked, and finds the references a claim rests on", () =>
  withHarness(async ({ call, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    const used = await call("library.sources", { usedInClaim: true, includeClaims: true });
    assert.deepEqual(refs(used), [
      "thesis:S-0001",
      "thesis:S-0002",
      "thesis:S-0003",
      "thesis:S-0004",
    ]);
    assert.ok((used.rows[0]?.claims ?? 0) > 1);
    const plain = await call("library.sources", { limit: 1 });
    assert.equal(plain.rows[0]?.claims, undefined);
  }));

test("library.source.uses names the claims, the maps and the manuscripts", () =>
  withHarness(async ({ call, raw, fixture }) => {
    await seedLedger(fixture.thesisRoot);
    writeFileSync(
      join(fixture.projectDir, "maps", "models.canvas"),
      JSON.stringify({
        nodes: [
          {
            id: "a",
            type: "text",
            text: "[[ref:thesis:S-0001]]",
            x: 0,
            y: 0,
            width: 10,
            height: 10,
          },
        ],
        edges: [],
      }),
    );
    const uses = await call("library.source.uses", { qualifiedRef: "thesis:S-0001" });
    assert.ok(uses.claims.some((claim) => claim.id === "C-004"));
    assert.equal(uses.claims[0]?.states["execution-reproduction"] !== undefined, true);
    assert.deepEqual(uses.maps, ["maps/fatigue.canvas", "maps/models.canvas"]);
    assert.deepEqual(uses.manuscripts, ["manuscript/main.tex"]);
    assert.deepEqual(await call("library.source.uses", { qualifiedRef: "thesis:S-0005" }), {
      claims: [],
      maps: [],
      manuscripts: [],
      passages: [],
    });
    assert.equal(
      errorOf(await raw("library.source.uses", { qualifiedRef: "thesis:S-9999" })).code,
      "not_found",
    );
  }));

test("library.source.citation writes the reference as text, as BibTeX and as a key", () =>
  withHarness(async ({ call }) => {
    const cited = await call("library.source.citation", { qualifiedRef: "thesis:S-0001" });
    assert.equal(cited.key, "adaptive");
    assert.match(
      cited.text,
      /^Lovelace, A\. \(2019\)\. Adaptive mesh refinement for wave propagation\. /,
    );
    assert.match(cited.text, /https:\/\/doi\.org\/10\.5555\/thesis\.1$/);
    assert.match(cited.bibtex, /^@\w+\{adaptive,/);
  }));

test("library.export gives the references named as a file, with the keys of the manuscript", () =>
  withHarness(async ({ call, raw }) => {
    const refs = ["thesis:S-0005", "thesis:S-0001"];
    const { file, count } = await call("library.export", { refs, format: "bibtex" });
    assert.equal(count, 2);
    const text = Buffer.from(file, "base64").toString("utf8");
    assert.ok(text.indexOf("@") < text.indexOf("{adaptive,"), "in the order asked");
    assert.match(text, /abstract = \{/);
    const plain = async (format: "keys" | "text") =>
      Buffer.from((await call("library.export", { refs, format })).file, "base64").toString("utf8");
    assert.match(await plain("keys"), /^[^,\s]+,adaptive$/);
    assert.match((await plain("text")).split("\n\n")[1] ?? "", /^Lovelace, A\. \(2019\)/);
    assert.equal(
      errorOf(await raw("library.export", { refs: ["thesis:S-9999"], format: "ris" })).code,
      "not_found",
    );
  }));

test("what a person writes to find a reference is read as a DOI, an arXiv number, an ISBN or a title", () => {
  assert.deepEqual(readSought("https://doi.org/10.1000/XYZ.1"), {
    kind: "doi",
    value: "10.1000/xyz.1",
  });
  assert.deepEqual(readSought("arXiv:2101.00001v2"), {
    kind: "doi",
    value: "10.48550/arxiv.2101.00001",
  });
  assert.deepEqual(readSought("https://arxiv.org/abs/2101.00001"), {
    kind: "doi",
    value: "10.48550/arxiv.2101.00001",
  });
  assert.equal(readSought("978-0-306-40615-7").kind, "isbn");
  assert.deepEqual(readSought(" Fatigue of joints "), {
    kind: "title",
    value: "Fatigue of joints",
  });
});

const answering = (items: object[]): HttpClient => ({
  get: async (url) =>
    url.includes("query.bibliographic") || url.includes("filter=isbn")
      ? { status: 200, headers: {}, body: JSON.stringify({ message: { items } }) }
      : url.startsWith("https://api.crossref.org/")
        ? { status: 200, headers: {}, body: JSON.stringify({ message: items[0] ?? {} }) }
        : { status: 404, headers: {}, body: "" },
});

test("library.reference.find offers the work with that title, and never a near one", () =>
  withHarness(
    async ({ call }) => {
      const found = await call("library.reference.find", { text: "a new work on JOINTS" });
      assert.equal(found.status, "found");
      assert.equal(found.fields.doi, "10.1000/new.1");
      const near = await call("library.reference.find", { text: "Another work on joints" });
      assert.equal(near.status, "nothing_found");
      const held = await call("library.reference.find", { text: "10.5555/thesis.1" });
      assert.equal(held.status, "known");
      assert.equal(held.known?.qualifiedRef, "thesis:S-0001");
    },
    {
      http: answering([
        {
          title: ["A new work on joints"],
          DOI: "10.1000/new.1",
          issued: { "date-parts": [[2021]] },
        },
      ]),
    },
  ));

test("library.reference.find without a network says so", () =>
  withHarness(async ({ raw }) => {
    assert.equal(
      errorOf(await raw("library.reference.find", { text: "10.1000/unknown.9" })).code,
      "network_not_granted",
    );
  }));

test("library.reference.add makes the reference, refuses a second one and leaves nothing to review", () =>
  withHarness(async ({ call, raw }) => {
    const fields = {
      title: "Typed by hand",
      authors: ["Grace Hopper"],
      year: "1952",
      doi: "10.1000/hand.1",
    };
    const added = await call("library.reference.add", { libraryId: "thesis", fields });
    const detail = await call("library.source", { qualifiedRef: added.qualifiedRef });
    assert.equal(detail.metadata.title, "Typed by hand");
    assert.deepEqual(detail.metadata.authors, ["Grace Hopper"]);
    assert.equal(detail.metadata.year, 1952);
    assert.equal(
      errorOf(await raw("library.reference.add", { libraryId: "thesis", fields })).code,
      "duplicate",
    );
    assert.equal(
      errorOf(
        await raw("library.reference.add", { libraryId: "lab-shared", fields: { title: "x" } }),
      ).code,
      "read_only_library",
    );
    assert.equal(
      errorOf(await raw("library.reference.add", { libraryId: "thesis", fields: {} })).code,
      "invalid_params",
    );
    const { documents } = await call("imports.list", {});
    assert.equal(documents.filter((document) => document.state === "waiting").length, 0);
  }));

test("library.source says which file a reference came from, and what the sources state about a retraction", () =>
  withHarness(async ({ call, fixture }) => {
    const { metadata } = await call("library.source", { qualifiedRef: "thesis:S-0001" });
    assert.ok((metadata.importedFrom ?? "").length > 0);
    assert.equal(metadata.retraction, undefined, "no source was asked");
    const catalog = LibraryCatalog.open(fixture.thesisRoot);
    const stated = (provider: string, retracted: boolean, asOf: string) =>
      ({ sourceId: "S-0001", provider, asOf, fields: { retracted } }) as never;
    const withStatements = (...descriptors: never[]) =>
      retractionOf({ state: { ...catalog.state, descriptors } } as never, "S-0001", "me");
    assert.deepEqual(withStatements(stated("crossref", false, "2026-12-20")), {
      reported: false,
      by: ["crossref"],
      asOf: "2026-12-20",
    });
    // One source that reports it is enough, and only that one is named.
    assert.deepEqual(
      withStatements(
        stated("openalex", false, "2026-12-21"),
        stated("crossref", true, "2026-12-20"),
      ),
      {
        reported: true,
        by: ["crossref"],
        asOf: "2026-12-20",
        silent: ["openalex"],
        mark: "reported",
      },
    );
  }));

test("imports.list names the reference that already has the identifier of a waiting document", () =>
  withHarness(async ({ call, fixture }) => {
    const { metadata, qualifiedRef } = await call("library.source", {
      qualifiedRef: "thesis:S-0001",
    });
    const doi = metadata.identifiers.find(({ scheme }) => scheme === "doi")?.value;
    assert.ok(doi);
    writeFileSync(
      join(fixture.projectDir, "held.bib"),
      `@article{held, title={The same work}, doi={${doi}}, year={2020}}
@article{other, title={Another work}, doi={10.5555/another.1}, year={2020}}`,
    );
    await call("library.importFile", { path: "held.bib", libraryId: "thesis" });
    const { documents } = await call("imports.list", {});
    const of = (title: string) => documents.find((row) => row.fields.title === title);
    assert.deepEqual(of("The same work")?.heldBy, { scheme: "doi", qualifiedRef });
    assert.equal(of("Another work")?.heldBy, undefined);
  }));

test("library.inspect says what a folder holds, and library.uses what rests on a library", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const found = await call("library.inspect", { root: fixture.thesisRoot });
    assert.deepEqual([found.library, found.id, found.sourceCount], [true, "thesis", 12]);
    assert.deepEqual(await call("library.inspect", { root: "papers" }), {
      library: false,
      pdfs: true,
    });
    assert.ok(errorOf(await raw("library.inspect", { root: "nowhere" })).code);
    assert.deepEqual(await call("library.uses", { libraryId: "thesis" }), {
      claims: 0,
      // The project's own paper cites one of its references.
      manuscripts: 1,
    });
    await seedLedger(fixture.thesisRoot);
    assert.ok((await call("library.uses", { libraryId: "thesis" })).claims > 1);
    assert.equal((await call("library.uses", { libraryId: "lab-shared" })).claims, 0);
  }));

test("a document held back for a reference is decided by the person: two works, and the library takes it", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const { metadata, qualifiedRef } = await call("library.source", {
      qualifiedRef: "thesis:S-0001",
    });
    const doi = metadata.identifiers.find(({ scheme }) => scheme === "doi")?.value as string;
    writeFileSync(
      join(fixture.projectDir, "held.bib"),
      `@article{one, title={A comment on that work}, author={Sosa, A.}, doi={${doi}}, year={2020}}
@article{two, title={${metadata.title}}, author={Sosa, A.}, year={${metadata.year}}}`,
    );
    const { documentIds } = await call("library.importFile", {
      path: "held.bib",
      libraryId: "thesis",
    });
    const [sameDoi, sameTitle] = documentIds as [string, string];
    const row = async (id: string) =>
      (await call("imports.list", {})).documents.find((one) => one.id === id);
    // Nothing is known of the title until a library is asked to take the document; then the question stays with it.
    assert.equal((await row(sameTitle))?.heldBy, undefined);
    assert.equal(
      errorOf(await raw("imports.promote", { id: sameTitle, libraryId: "thesis" })).code,
      "duplicate",
    );
    assert.deepEqual((await row(sameTitle))?.heldBy, { scheme: "title", qualifiedRef });
    // The same DOI and another title: the library cannot say, and nothing entered it.
    assert.ok(errorOf(await raw("imports.promote", { id: sameDoi, libraryId: "thesis" })).code);
    assert.deepEqual((await row(sameDoi))?.heldBy, { scheme: "doi", qualifiedRef });

    for (const id of [sameDoi, sameTitle]) {
      const said = await call("imports.keepApart", { id, qualifiedRef });
      assert.deepEqual(said.apart, [qualifiedRef]);
      assert.equal((await row(id))?.heldBy, undefined);
      const { sourceId } = await call("imports.promote", { id, libraryId: "thesis" });
      assert.notEqual(`thesis:${sourceId}`, qualifiedRef);
      assert.equal(
        (await call("library.source", { qualifiedRef })).metadata.title,
        metadata.title,
        "the reference they were held back for is as it was",
      );
    }
    assert.equal(
      errorOf(await raw("imports.keepApart", { id: sameDoi, qualifiedRef })).code,
      "rejected",
    );
  }));
