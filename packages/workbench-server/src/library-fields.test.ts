import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { admitImport, ingestProviderJson, loadLibraryState } from "@kinquiria/library";
import { createWorkbenchServer } from "./server.js";
import { importBibliography, withHarness } from "./test-support.js";

const TS = "2026-10-25T12:00:00.000Z";

const OPENALEX = JSON.stringify({
  results: [
    {
      id: "https://openalex.org/W1",
      title: "Stiffness degradation of adhesive joints",
      doi: "https://doi.org/10.5555/fields",
      publication_year: 2019,
      type: "article",
      cited_by_count: 143,
      authorships: [
        {
          author: {
            id: "https://openalex.org/A5001",
            display_name: "Chidi Okonkwo",
            orcid: "https://orcid.org/0000-0002-1825-0097",
          },
          institutions: [{ display_name: "University of Westbrook", country_code: "GB" }],
        },
        { author: { display_name: "Jonas Reuter" }, institutions: [] },
      ],
    },
  ],
});

test("library.source and library.sources carry the kind, added date, citations, ORCID and affiliations the library stores", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-fields-"));
  const root = layoutPath(dir, "defaultLibrary");
  const imported = ingestProviderJson(OPENALEX, { provider: "openalex" });
  await admitImport({
    root,
    importId: "I-0001",
    format: imported.format,
    adapterVersion: imported.adapterVersion,
    payloadHash: imported.payloadHash,
    inputName: "openalex.json",
    provider: "openalex",
    entries: imported.entries,
    state: loadLibraryState(root),
    policy: { admitWithoutIdentifier: true },
    actor: { id: "test" },
    ts: TS,
  });
  assert.deepEqual(
    (loadLibraryState(root).authors ?? []).map(({ providerIds }) =>
      providerIds?.map((one) => one.value),
    ),
    [["A5001"], undefined],
  );
  const server = createWorkbenchServer({
    projectDir: dir,
    registry: join(dir, "reg.json"),
    now: () => new Date(TS),
  });
  try {
    const page = await server.handle({ id: "1", method: "library.sources", params: {} });
    assert.ok(page.ok, JSON.stringify(page));
    const [row] = (page.result as { rows: Record<string, unknown>[] }).rows;
    assert.ok(row);
    assert.equal(row.workKind, "article");
    assert.deepEqual(row.attachments, []);
    assert.equal(row.pdf, "none");
    assert.equal(row.citedBy, 143);
    const detail = await server.handle({
      id: "2",
      method: "library.source",
      params: { qualifiedRef: row.qualifiedRef },
    });
    assert.ok(detail.ok, JSON.stringify(detail));
    const { metadata } = detail.result as {
      metadata: {
        workKind: string;
        added?: string;
        citedBy?: unknown;
        volume?: string;
        pages?: string;
        authorDetails: { name: string; orcid?: string; affiliations?: string[] }[];
      };
    };
    assert.equal(metadata.workKind, "article");
    assert.equal(metadata.added, TS);
    assert.deepEqual(metadata.citedBy, { count: 143, provider: "openalex", asOf: TS });
    assert.equal("volume" in metadata, false, "a field no record states is absent");
    assert.equal("pages" in metadata, false);
    const [first, second] = metadata.authorDetails;
    assert.equal(first?.name, "Chidi Okonkwo");
    assert.match(first?.orcid ?? "", /0000-0002-1825-0097$/);
    assert.deepEqual(first?.affiliations, ["University of Westbrook"]);
    assert.deepEqual(second, { name: "Jonas Reuter" });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a .bib entry's volume and pages are read back, and a reference without them has none", () =>
  withHarness(async ({ call, fixture }) => {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(join(fixture.projectDir, "refs"), { recursive: true });
    writeFileSync(
      join(fixture.projectDir, "refs", "vp.bib"),
      [
        "@article{vp2019, title = {Paged Work}, author = {Ada Lovelace}, year = 2019, journal = {Composite Structures}, volume = {218}, pages = {14--27}, doi = {10.1000/vp.2019}}",
        "@book{bare2020, title = {Bare Book}, author = {Ada Lovelace}, year = 2020, publisher = {P}, isbn = {9780306406157}}",
        "",
      ].join("\n"),
    );
    await importBibliography(call, "refs/vp.bib", "thesis");
    const page = await call("library.sources", { libraryId: "thesis", filter: "Work" });
    const paged = page.rows.find((r) => r.title === "Paged Work");
    assert.ok(paged);
    assert.equal(paged.workKind, "article");
    assert.deepEqual(paged.attachments, []);
    const detail = await call("library.source", { qualifiedRef: paged.qualifiedRef });
    assert.equal(detail.metadata.volume, "218");
    assert.match(detail.metadata.pages ?? "", /14.*27/);
    assert.equal(detail.metadata.workKind, "article");
    assert.equal(detail.metadata.authorDetails?.length, detail.metadata.authors.length);
    assert.equal("citedBy" in detail.metadata, false);
    const bare = (await call("library.sources", { libraryId: "thesis", filter: "Bare Book" }))
      .rows[0];
    assert.ok(bare);
    assert.equal(bare.workKind, "book");
    assert.equal("citedBy" in bare, false);
    const bareDetail = await call("library.source", { qualifiedRef: bare.qualifiedRef });
    assert.equal("volume" in bareDetail.metadata, false);
    assert.equal("pages" in bareDetail.metadata, false);
  }));
