import assert from "node:assert/strict";
import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { HttpClient } from "@kinquiria/discovery";
import { loadCatalogState } from "@kinquiria/library";
import { fixturePdf } from "./fixture.js";
import { errorOf, type Harness, NOW, withHarness } from "./test-support.js";

/*
 * The documents to review (S14): a PDF or a bibliography file lands in the inbox with the metadata
 * that could be read. Nothing enters a library by itself; a person promotes each document.
 * The inbox methods are called through `raw` and read back as local shapes, so these tests state the
 * contract the app consumes, not the generated types.
 */

const REFS = fileURLToPath(new URL("../src/fixtures/refs.bib", import.meta.url));
const WAVE = "Wave propagation on adaptive grids";

interface InboxRow {
  id: string;
  state: "waiting" | "promoted";
  format: string;
  source: string;
  entryKey?: string;
  libraryId: string;
  importedAt: string;
  outcome: string;
  identifiedBy?: { scheme: string; value: string };
  fields: Record<string, unknown>;
  typed: string[];
  promotedTo?: { libraryId: string; sourceId: string; by: string; ts: string };
}

interface ImportReport {
  admitted: string[];
  matched: string[];
  documentIds: string[];
  documents: number;
  identified: number;
  nothingRead: number;
  alreadyInInbox: number;
  problems: string[];
}

async function ok<T>(
  raw: (method: string, params: unknown) => Promise<unknown>,
  method: string,
  params: unknown,
): Promise<T> {
  const response = (await raw(method, params)) as { ok: boolean; result?: T; error?: unknown };
  assert.equal(response.ok, true, `${method}: ${JSON.stringify(response)}`);
  return response.result as T;
}

test("library.importFile sends every entry of a .bib to the documents to review and admits none", () =>
  withHarness(async ({ call, raw, fixture }) => {
    await copyFile(REFS, join(fixture.projectDir, "refs.bib"));
    const before = (await call("library.sources", { libraryId: "thesis" })).total;
    const report = await ok<ImportReport>(raw, "library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    assert.deepEqual(report.admitted, []);
    assert.deepEqual(report.matched, []);
    assert.equal(report.documents, 4);
    assert.equal(report.documentIds.length, 4);
    for (const id of report.documentIds) assert.match(id, /^D-\d{4}$/);
    // Three carry a DOI; the fourth carries none and is kept anyway, as its title was read.
    assert.equal(report.identified, 3);
    assert.equal(report.nothingRead, 0);
    assert.equal(report.alreadyInInbox, 0);
    assert.equal(
      (await call("library.sources", { libraryId: "thesis" })).total,
      before,
      "no source was written to the library",
    );
    const inbox = await ok<{ documents: InboxRow[] }>(raw, "imports.list", {});
    assert.equal(inbox.documents.length, 4);
  }));

test("imports.list returns one row per document with what was read, where it came from, when, its outcome and its library", () =>
  withHarness(async ({ raw, fixture }) => {
    await copyFile(REFS, join(fixture.projectDir, "refs.bib"));
    await ok(raw, "library.importFile", { path: "refs.bib", libraryId: "thesis" });
    const { documents } = await ok<{ documents: InboxRow[] }>(raw, "imports.list", {});
    const wave = documents.find((row) => row.fields.title === WAVE);
    assert.ok(wave, "the wave2021 entry is listed");
    assert.deepEqual(
      {
        state: wave.state,
        format: wave.format,
        source: wave.source,
        entryKey: wave.entryKey,
        libraryId: wave.libraryId,
        importedAt: wave.importedAt,
        outcome: wave.outcome,
        identifiedBy: wave.identifiedBy,
        typed: wave.typed,
      },
      {
        state: "waiting",
        format: "bibtex",
        source: "refs.bib",
        entryKey: "wave2021",
        libraryId: "thesis",
        importedAt: NOW.toISOString(),
        outcome: "identified",
        identifiedBy: { scheme: "doi", value: "10.5555/discover.1" },
        typed: [],
      },
    );
    assert.deepEqual(wave.fields.authors, ["Ada Lovelace", "Grace Hopper"]);
    assert.equal(wave.fields.year, "2021");
    assert.equal(wave.fields.container, "Journal of Discovery");
    assert.equal(wave.promotedTo, undefined);
    const notes = documents.find(
      (row) => row.fields.title === "Unpublished notes on solver tolerances",
    );
    assert.equal(
      notes?.outcome,
      "from_bib",
      "a title without an identifier is read, not identified",
    );
  }));

test("imports.update validates the metadata a person types and marks only the values that changed", () =>
  withHarness(async ({ raw, fixture }) => {
    await copyFile(REFS, join(fixture.projectDir, "refs.bib"));
    const { documentIds } = await ok<ImportReport>(raw, "library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    const [mesh] = documentIds.slice(1, 2);
    assert.ok(mesh);
    const refused = async (fields: Record<string, unknown>, id = mesh) =>
      errorOf(await raw("imports.update", { id, fields })).code;
    assert.equal(await refused({ doi: "not a doi" }), "invalid_params");
    assert.equal(await refused({ year: "20x1" }), "invalid_params");
    assert.equal(await refused({ url: "ftp://example.org/x" }), "invalid_params");
    assert.equal(await refused({ title: "   " }), "invalid_params");
    assert.equal(await refused({ abstract: "A typed abstract." }, "D-9999"), "not_found");
    const updated = await ok<InboxRow>(raw, "imports.update", {
      id: mesh,
      fields: { abstract: "A typed abstract.", year: "2022" },
    });
    assert.equal(updated.fields.abstract, "A typed abstract.");
    assert.deepEqual(updated.typed, ["abstract"], "the unchanged year is not marked as typed");
    const { documents } = await ok<{ documents: InboxRow[] }>(raw, "imports.list", {});
    assert.deepEqual(
      documents.find((row) => row.id === mesh)?.typed,
      ["abstract"],
      "the edit is kept in the inbox",
    );
  }));

test("imports.update refuses a DOI or ISBN that a library or another waiting document holds, and names the record", () =>
  withHarness(async ({ raw, fixture }) => {
    await copyFile(REFS, join(fixture.projectDir, "refs.bib"));
    const { documentIds } = await ok<ImportReport>(raw, "library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    const [wave, mesh, adaptive] = documentIds;
    assert.ok(wave && mesh && adaptive);
    // adaptive2019 holds DOI 10.5555/thesis.1 in the thesis library: a waiting document may not take it.
    const inLibrary = errorOf(
      await raw("imports.update", { id: mesh, fields: { doi: "10.5555/thesis.1" } }),
    );
    assert.equal(inLibrary.code, "duplicate");
    assert.match(
      inLibrary.message,
      /^DOI 10\.5555\/thesis\.1 already belongs to Thesis as thesis:S-\d{4}$/,
    );
    // mesh2022 holds DOI 10.5555/discover.2 as a waiting document: wave2021 may not take it.
    const waiting = errorOf(
      await raw("imports.update", { id: wave, fields: { doi: "10.5555/discover.2" } }),
    );
    assert.equal(waiting.code, "duplicate");
    assert.equal(
      waiting.message,
      `DOI 10.5555/discover.2 already belongs to Documents to review as ${mesh}`,
    );
    // A record keeps its own DOI: saying the same value again is not a collision.
    await ok<InboxRow>(raw, "imports.update", {
      id: mesh,
      fields: { doi: "10.5555/discover.2" },
    });
    // An ISBN another waiting document holds is refused the same way.
    await ok<InboxRow>(raw, "imports.update", { id: mesh, fields: { isbn: "978-3-16-148410-0" } });
    const isbn = errorOf(
      await raw("imports.update", { id: adaptive, fields: { isbn: "9783161484100" } }),
    );
    assert.equal(isbn.code, "duplicate");
    assert.equal(
      isbn.message,
      `ISBN 9783161484100 already belongs to Documents to review as ${mesh}`,
    );
    // A refusal writes nothing: wave2021 still holds its own DOI and adaptive2019 has no ISBN.
    const { documents } = await ok<{ documents: InboxRow[] }>(raw, "imports.list", {});
    assert.equal(documents.find((row) => row.id === wave)?.fields.doi, "10.5555/discover.1");
    assert.equal(documents.find((row) => row.id === adaptive)?.fields.isbn, undefined);
  }));

test("imports.promote writes the document into the chosen library through admission and records who and when", () =>
  withHarness(async ({ call, raw, fixture }) => {
    await copyFile(REFS, join(fixture.projectDir, "refs.bib"));
    const { documentIds } = await ok<ImportReport>(raw, "library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    const wave = documentIds[0];
    assert.ok(wave);
    const before = (await call("library.sources", { libraryId: "thesis" })).total;
    const promoted = await ok<{
      id: string;
      libraryId: string;
      sourceId: string;
      importId: string;
    }>(raw, "imports.promote", { id: wave, libraryId: "thesis" });
    assert.equal(promoted.id, wave);
    assert.equal(promoted.libraryId, "thesis");
    assert.match(promoted.sourceId, /^S-\d{4}$/);
    assert.match(promoted.importId, /^I-\d{4}$/);
    const after = await call("library.sources", { libraryId: "thesis" });
    assert.equal(after.total, before + 1);
    assert.ok(after.rows.some((row) => row.title === WAVE));
    const imports = loadCatalogState(fixture.thesisRoot).state.imports;
    assert.ok(
      imports.some((record) => record.id === promoted.importId),
      "the admission wrote its import record in the library",
    );
    const { documents } = await ok<{ documents: InboxRow[] }>(raw, "imports.list", {});
    const row = documents.find((item) => item.id === wave);
    assert.equal(row?.state, "promoted");
    assert.equal(row?.promotedTo?.libraryId, "thesis");
    assert.equal(row?.promotedTo?.sourceId, promoted.sourceId);
    assert.equal(row?.promotedTo?.by, "app:workbench");
    assert.equal(row?.promotedTo?.ts, NOW.toISOString());
    // A promoted document is not promoted twice.
    assert.equal(
      errorOf(await raw("imports.promote", { id: wave, libraryId: "thesis" })).code,
      "rejected",
    );
    assert.equal(
      errorOf(await raw("imports.update", { id: wave, fields: { abstract: "late" } })).code,
      "rejected",
      "a promoted document is no longer edited in the inbox",
    );
  }));

test("imports.promote refuses a duplicate and a read-only library without writing", () =>
  withHarness(async ({ call, raw, fixture }) => {
    await copyFile(REFS, join(fixture.projectDir, "refs.bib"));
    const { documentIds } = await ok<ImportReport>(raw, "library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    // adaptive2019 carries DOI 10.5555/thesis.1, which the thesis library already holds.
    const adaptive = documentIds[2];
    const wave = documentIds[0];
    assert.ok(adaptive && wave);
    const thesisBefore = (await call("library.sources", { libraryId: "thesis" })).total;
    assert.equal(
      errorOf(await raw("imports.promote", { id: adaptive, libraryId: "thesis" })).code,
      "duplicate",
    );
    assert.equal(
      errorOf(await raw("imports.promote", { id: wave, libraryId: "lab-shared" })).code,
      "read_only_library",
    );
    assert.equal(
      errorOf(await raw("imports.promote", { id: wave, libraryId: "nope" })).code,
      "not_found",
    );
    assert.equal((await call("library.sources", { libraryId: "thesis" })).total, thesisBefore);
    assert.equal((await call("library.sources", { libraryId: "lab-shared" })).total, 6);
    const { documents } = await ok<{ documents: InboxRow[] }>(raw, "imports.list", {});
    assert.ok(
      documents.every((row) => row.state === "waiting"),
      "refused documents stay waiting",
    );
  }));

test("library.importFile run again lists the same documents and adds none", () =>
  withHarness(async ({ raw, fixture }) => {
    await copyFile(REFS, join(fixture.projectDir, "refs.bib"));
    const first = await ok<ImportReport>(raw, "library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    const again = await ok<ImportReport>(raw, "library.importFile", {
      path: "refs.bib",
      libraryId: "thesis",
    });
    assert.deepEqual(again.documentIds, first.documentIds);
    assert.equal(again.alreadyInInbox, 4);
    const { documents } = await ok<{ documents: InboxRow[] }>(raw, "imports.list", {});
    assert.equal(documents.length, 4);
  }));

/*
 * `imports.lookupDoi`: the metadata providers' answer for one DOI, so the editor can offer to fill every
 * field the DOI knows. It reads and writes nothing; a test says exactly what was asked of the network.
 */

/** A Crossref record for 10.5555/lookup.9: the fields a publisher deposits, and no abstract. */
const CROSSREF_RECORD = {
  DOI: "10.5555/lookup.9",
  title: ["Cohesive-zone calibration under spectrum loading in joints"],
  author: [
    { given: "J.", family: "Ruiz" },
    { given: "K.", family: "Brandt" },
  ],
  "container-title": ["International Journal of Fatigue"],
  issued: { "date-parts": [[2024, 5, 3]] },
  volume: "131",
  page: "105-119",
  publisher: "Elsevier",
  ISSN: ["0142-1123"],
  subject: ["Mechanics of Materials"],
  type: "journal-article",
  URL: "https://example.org/lookup.9",
};

const CROSSREF_FIELDS = {
  title: "Cohesive-zone calibration under spectrum loading in joints",
  authors: ["Ruiz, J.", "Brandt, K."],
  year: "2024",
  container: "International Journal of Fatigue",
  doi: "10.5555/lookup.9",
  issn: "0142-1123",
  url: "https://example.org/lookup.9",
  keywords: ["Mechanics of Materials"],
  volume: "131",
  pages: "105-119",
  publisher: "Elsevier",
  entryType: "journal-article",
};

interface DoiLookup {
  status: "found" | "nothing_found";
  doi: string;
  providers: string[];
  provider?: string;
  fields: Record<string, unknown>;
  problems: string[];
}

/**
 * The fake network: it answers from `answers` (a URL prefix each), records every address asked, and
 * `refuse` stands for a build without a network grant.
 */
function fakeHttp(answers: Record<string, { status: number; body: string } | "refuse">) {
  const asked: string[] = [];
  const client: HttpClient = {
    async get(url) {
      asked.push(url);
      const key = Object.keys(answers)
        .filter((candidate) => url.startsWith(candidate))
        .sort((a, b) => b.length - a.length)[0];
      const answer = key === undefined ? undefined : answers[key];
      if (answer === "refuse")
        throw new Error("no network grant: this build cannot reach any provider");
      return answer === undefined
        ? { status: 404, headers: {}, body: "nothing recorded for this address" }
        : { status: answer.status, headers: {}, body: answer.body };
    },
  };
  return { client, asked };
}

const crossrefWork = (record: unknown) => ({
  status: 200,
  body: JSON.stringify({ message: record }),
});

const openalexWork = (record: unknown) => ({
  status: 200,
  body: JSON.stringify({ meta: { count: 1 }, results: [record] }),
});

test("imports.lookupDoi refuses a value that is not a DOI, with invalid_params and no request", () => {
  const http = fakeHttp({});
  return withHarness(
    async ({ raw }) => {
      const malformed = errorOf(await raw("imports.lookupDoi", { doi: "10.1234 bad doi" }));
      assert.equal(malformed.code, "invalid_params");
      assert.equal(malformed.message, '"10.1234 bad doi" is not a valid DOI');
      assert.equal(errorOf(await raw("imports.lookupDoi", { doi: "   " })).code, "invalid_params");
      assert.deepEqual(http.asked, [], "no provider was asked");
    },
    { http: http.client },
  );
});

test("imports.lookupDoi answers nothing found when no provider knows the DOI, and writes nothing", () => {
  const http = fakeHttp({});
  return withHarness(
    async ({ raw }) => {
      const answer = await ok<DoiLookup>(raw, "imports.lookupDoi", { doi: "10.5555/nobody.1" });
      assert.deepEqual(answer, {
        status: "nothing_found",
        doi: "10.5555/nobody.1",
        providers: ["crossref", "openalex", "doi"],
        fields: {},
        problems: [],
      });
      assert.deepEqual(
        http.asked,
        [
          "https://api.crossref.org/works/10.5555%2Fnobody.1",
          "https://api.openalex.org/works?filter=doi%3A10.5555%2Fnobody.1&per_page=1",
          "https://doi.org/10.5555/nobody.1",
        ],
        "Crossref first, then OpenAlex, then the agency of the DOI",
      );
      assert.deepEqual(
        await ok<{ documents: unknown[] }>(raw, "imports.list", {}),
        { documents: [] },
        "no document was made",
      );
    },
    { http: http.client },
  );
});

test("imports.lookupDoi asks the agency of the DOI for what neither index has, such as a program", () => {
  const http = fakeHttp({
    "https://doi.org/10.5555/program.1": {
      status: 200,
      body: JSON.stringify({
        type: "software",
        title: "A thermal simulator",
        author: [{ family: "Painter", given: "Scott" }, { literal: "The Simulator Team" }],
        issued: { "date-parts": [[2020, 3, 25]] },
        publisher: "Zenodo",
        DOI: "10.5555/PROGRAM.1",
      }),
    },
  });
  return withHarness(
    async ({ raw }) => {
      const answer = await ok<DoiLookup>(raw, "imports.lookupDoi", { doi: "10.5555/program.1" });
      assert.equal(answer.provider, "doi");
      assert.deepEqual(
        [answer.fields.title, answer.fields.authors, answer.fields.year, answer.fields.publisher],
        ["A thermal simulator", ["Painter, Scott", "The Simulator Team"], "2020", "Zenodo"],
      );
    },
    { http: http.client },
  );
});

test("imports.lookupDoi refuses with the established wording and code when the build has no network grant", () =>
  withHarness(async ({ raw }) => {
    const error = errorOf(await raw("imports.lookupDoi", { doi: "10.5555/lookup.9" }));
    assert.equal(error.code, "network_not_granted");
    assert.equal(error.message, "this build has no network grant; online lookup is unavailable");
  }));

test("imports.lookupDoi names the provider that answered and returns only the fields the library stores", () => {
  const http = fakeHttp({
    "https://api.crossref.org/works/": crossrefWork(CROSSREF_RECORD),
    "https://api.openalex.org/works": openalexWork({ display_name: "not asked" }),
  });
  return withHarness(
    async ({ call, raw }) => {
      const before = (await call("library.sources", { libraryId: "thesis" })).total;
      // A resolver prefix and capitals are the same DOI: the answer carries its normalized form.
      const answer = await ok<DoiLookup>(raw, "imports.lookupDoi", {
        doi: "https://doi.org/10.5555/LOOKUP.9",
      });
      assert.deepEqual(answer, {
        status: "found",
        doi: "10.5555/lookup.9",
        providers: ["crossref"],
        provider: "crossref",
        fields: CROSSREF_FIELDS,
        problems: [],
      });
      assert.deepEqual(
        Object.keys(answer.fields).filter(
          (name) =>
            ![
              "title",
              "authors",
              "year",
              "container",
              "doi",
              "isbn",
              "issn",
              "url",
              "abstract",
              "keywords",
              "volume",
              "pages",
              "publisher",
              "entryType",
            ].includes(name),
        ),
        [],
        "every field is one the library model stores",
      );
      assert.equal(answer.fields.abstract, undefined, "a record with no abstract invents none");
      assert.equal(
        answer.fields.isbn,
        undefined,
        "a journal article has no ISBN, and none is made up",
      );
      assert.deepEqual(http.asked, ["https://api.crossref.org/works/10.5555%2Flookup.9"]);
      assert.equal(
        (await call("library.sources", { libraryId: "thesis" })).total,
        before,
        "a lookup writes no source",
      );
    },
    { http: http.client },
  );
});

test("imports.lookupDoi answers from OpenAlex when Crossref does not know the DOI", () => {
  const http = fakeHttp({
    "https://api.openalex.org/works": openalexWork({
      id: "https://openalex.org/W2741809807",
      doi: "https://doi.org/10.5555/lookup.9",
      display_name: "Cohesive-zone calibration under spectrum loading in joints",
      publication_year: 2024,
      authorships: [{ author: { display_name: "J. Ruiz" } }],
      primary_location: {
        source: { display_name: "International Journal of Fatigue" },
        landing_page_url: "https://example.org/lookup.9",
      },
    }),
  });
  return withHarness(
    async ({ raw }) => {
      const answer = await ok<DoiLookup>(raw, "imports.lookupDoi", { doi: "10.5555/lookup.9" });
      assert.equal(answer.status, "found");
      assert.equal(answer.provider, "openalex");
      assert.deepEqual(answer.providers, ["crossref", "openalex"]);
      assert.deepEqual(answer.fields, {
        title: "Cohesive-zone calibration under spectrum loading in joints",
        authors: ["J. Ruiz"],
        year: "2024",
        container: "International Journal of Fatigue",
        doi: "10.5555/lookup.9",
        url: "https://example.org/lookup.9",
      });
      assert.deepEqual(answer.problems, []);
    },
    { http: http.client },
  );
});

test("a document filled from the record still saves through imports.update and then goes into a library", () => {
  const http = fakeHttp({ "https://api.crossref.org/works/": crossrefWork(CROSSREF_RECORD) });
  return withHarness(
    async ({ call, raw, fixture }) => {
      await copyFile(REFS, join(fixture.projectDir, "refs.bib"));
      const { documentIds } = await ok<ImportReport>(raw, "library.importFile", {
        path: "refs.bib",
        libraryId: "thesis",
      });
      // The mesh2022 entry: a DOI was read, and the record knows more than the entry said.
      const mesh = documentIds[1];
      assert.ok(mesh);
      const answer = await ok<DoiLookup>(raw, "imports.lookupDoi", { doi: "10.5555/lookup.9" });
      assert.equal(answer.status, "found");
      // A person presses Fill and Save: the editor sends exactly the fields the answer holds.
      const filled = await ok<InboxRow>(raw, "imports.update", { id: mesh, fields: answer.fields });
      assert.equal(filled.fields.title, CROSSREF_FIELDS.title);
      assert.deepEqual(filled.fields.authors, CROSSREF_FIELDS.authors);
      assert.equal(filled.fields.volume, "131");
      assert.equal(filled.state, "waiting", "saving the edit promotes nothing");
      assert.ok(
        filled.typed.includes("title"),
        "what the record gave and the entry did not is marked",
      );
      const promoted = await ok<{ sourceId: string }>(raw, "imports.promote", {
        id: mesh,
        libraryId: "thesis",
      });
      const source = await call("library.source", {
        qualifiedRef: `thesis:${promoted.sourceId}`,
      });
      assert.equal(
        source.metadata.title,
        CROSSREF_FIELDS.title,
        "the library kept what the person filled from the record",
      );
      assert.equal(source.metadata.year, 2024);
      assert.equal(source.metadata.doi, "10.5555/lookup.9");
    },
    { http: http.client },
  );
});

test("the PDF of a reference that has none goes to it, and the document no longer waits", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const doi = "10.5555/joined.2024.7";
    await writeFile(
      join(fixture.projectDir, "one.bib"),
      `@article{one, title={A joined work}, author={Doe, J.}, year={2024}, doi={${doi}}}`,
    );
    await writeFile(join(fixture.projectDir, "one.pdf"), fixturePdf(`A joined work. doi: ${doi}`));
    const bib = await call("library.importFile", { path: "one.bib", libraryId: "thesis" });
    const { sourceId } = await call("imports.promote", {
      id: bib.documentIds?.[0] as string,
      libraryId: "thesis",
    });
    const pdf = await call("library.importFile", { path: "one.pdf", libraryId: "thesis" });
    const id = pdf.documentIds?.[0] as string;
    const waits = async () =>
      (await call("imports.list", {})).documents.find((document) => document.id === id);
    const qualifiedRef = `thesis:${sourceId}`;
    assert.deepEqual((await waits())?.heldBy, { scheme: "doi", qualifiedRef, lacksPdf: true });
    assert.deepEqual(await call("imports.joinMany", { ids: [id] }), { results: [{ id }] });
    assert.equal((await waits())?.promotedTo?.sourceId, sourceId);
    const { files, metadata } = await call("library.source", { qualifiedRef });
    assert.deepEqual(
      files.map(({ kind }) => kind),
      ["PDF"],
    );
    assert.equal(metadata.title, "A joined work");
    // It has one now, and a document that no longer waits is not joined twice.
    const { results } = await call("imports.joinMany", { ids: [id] });
    assert.equal(results[0]?.refused?.code, "not_found");
    assert.equal((await raw("imports.joinMany", { ids: [] })).ok, true);
  }));

/** Three works that wait for review, each with nothing in common with the others. */
async function threeWaiting({ call, fixture }: Harness): Promise<readonly string[]> {
  await writeFile(
    join(fixture.projectDir, "three.bib"),
    ["Creep of joints", "Wear of bearings", "Sliding of plates"]
      .map(
        (title, n) =>
          `@article{k${n}, title = {${title}}, author = {Name${n}, A.}, year = {200${n}}}`,
      )
      .join("\n"),
  );
  return (await call("library.importFile", { path: "three.bib", libraryId: "thesis" })).documentIds;
}

test("what the person changes while several are added is what the library gets", () =>
  withHarness(async (h) => {
    const ids = await threeWaiting(h);
    const [, second = "", third = ""] = ids;
    const all = h.call("imports.promoteMany", { ids, libraryId: "thesis" });
    const edited = h.call("imports.update", { id: third, fields: { title: "Corrected by hand" } });
    const gone = h.call("imports.discard", { id: second });
    const { results } = await all;
    await Promise.all([edited, gone]);
    const rows = (await h.call("imports.list", {})).documents;
    const third2 = rows.find(({ id }) => id === third);
    assert.equal(third2?.state, "promoted");
    assert.equal(
      rows.some(({ id }) => id === second),
      false,
    );
    assert.equal(results.find(({ id }) => id === second)?.refused?.code, "not_found");
    const { sourceId = "" } = third2?.promotedTo ?? {};
    const { metadata } = await h.call("library.source", { qualifiedRef: `thesis:${sourceId}` });
    assert.equal(metadata.title, "Corrected by hand");
  }));

test("of two PDFs of one work, a reference takes the first, and the other goes on waiting", () =>
  withHarness(async ({ call, fixture }) => {
    const doi = "10.5555/joined.2024.8";
    const write = (name: string, text: string) => writeFile(join(fixture.projectDir, name), text);
    await write(
      "one.bib",
      `@article{one, title={A joined work}, author={Doe, J.}, year={2024}, doi={${doi}}}`,
    );
    const importId = async (path: string) =>
      (await call("library.importFile", { path, libraryId: "thesis" })).documentIds?.[0] as string;
    const { sourceId } = await call("imports.promote", {
      id: await importId("one.bib"),
      libraryId: "thesis",
    });
    const ids: string[] = [];
    for (const name of ["article.pdf", "supplement.pdf"]) {
      await writeFile(join(fixture.projectDir, name), fixturePdf(`${name} doi: ${doi}`));
      ids.push(await importId(name));
    }
    const { results } = await call("imports.joinMany", { ids });
    assert.deepEqual(
      results.map(({ refused }) => refused?.code),
      [undefined, "rejected"],
    );
    const { files } = await call("library.source", { qualifiedRef: `thesis:${sourceId}` });
    assert.equal(files.length, 1);
  }));
