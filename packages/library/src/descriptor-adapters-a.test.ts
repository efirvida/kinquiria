import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  admitImport,
  ingestProviderJson,
  loadCatalogState,
  loadLibraryState,
  type ProviderName,
} from "./index.js";

const openalex = readFileSync(
  new URL("../src/fixtures/live/openalex.json", import.meta.url),
  "utf8",
);
const crossref = readFileSync(
  new URL("../src/fixtures/live/crossref.json", import.meta.url),
  "utf8",
);

function fields(provider: ProviderName, item: Record<string, unknown>) {
  const payload = provider === "openalex" ? { results: [item] } : { message: { items: [item] } };
  const result = ingestProviderJson(JSON.stringify(payload), { provider });
  assert.deepEqual(result.problems, []);
  return result.entries[0]?.fields;
}

test("real OpenAlex first record maps only stated descriptors", () => {
  const result = ingestProviderJson(openalex, { provider: "openalex" });
  assert.equal(result.entries.length, 2);
  const f = result.entries[0]?.fields;
  assert.equal(f?.openAccess, false);
  assert.equal(f?.retracted, false);
  assert.equal(f?.citations, 1948);
  assert.deepEqual(f?.fieldsOfStudy, ["Engineering", "Computer Science"]);
  assert.deepEqual(f?.subjects, [
    "Computational Mechanics",
    "Computational Theory and Mathematics",
  ]);
  assert.equal(f?.language, "en");
  for (const key of [
    "pdfUrl",
    "funders",
    "issn",
    "sourceType",
    "pageCount",
    "referenceDois",
    "citedByDois",
    "comments",
  ]) {
    assert.equal(Object.hasOwn(f ?? {}, key), false, key);
  }
  const second = result.entries[1]?.fields;
  assert.equal(second?.openAccess, true);
  assert.equal(
    second?.pdfUrl,
    "https://www.sciencedirect.com/science/article/pii/0377042794902909/pdf",
  );
  assert.equal(second?.issn, "0377-0427");
  assert.equal(second?.sourceType, "journal");
  assert.equal(second?.pageCount, 17);
  assert.equal(second?.referenceDois, undefined);
});

test("real Crossref first record preserves zero citations and report type", () => {
  const result = ingestProviderJson(crossref, { provider: "crossref" });
  assert.equal(result.entries.length, 2);
  const f = result.entries[0]?.fields;
  assert.equal(f?.citations, 0);
  assert.equal(f?.sourceType, "other");
  for (const key of [
    "language",
    "subjects",
    "funders",
    "issn",
    "pdfUrl",
    "openAccess",
    "retracted",
    "pageCount",
    "referenceDois",
    "fieldsOfStudy",
    "citedByDois",
    "comments",
  ]) {
    assert.equal(Object.hasOwn(f ?? {}, key), false, key);
  }
  assert.equal(result.entries[1]?.fields.sourceType, "conference");
});

for (const provider of ["openalex", "crossref"] as const) {
  test(`${provider} missing descriptor keys preserves legacy fields exactly`, () => {
    assert.deepEqual(fields(provider, { title: "Legacy title" }), { title: "Legacy title" });
  });
}

test("OpenAlex stated values, primary topic, funders and ISSN fallback", () => {
  assert.deepEqual(
    fields("openalex", {
      open_access: { is_oa: true },
      best_oa_location: { pdf_url: " https://example.org/a.pdf " },
      is_retracted: true,
      cited_by_count: 0,
      language: "es",
      topics: [
        { field: { display_name: "Math" }, subfield: { display_name: "Analysis" } },
        { field: { display_name: "Math" }, subfield: { display_name: "Analysis" } },
      ],
      primary_topic: { field: { display_name: "Engineering" } },
      funders: [{ display_name: "Agency" }, { display_name: "Agency" }],
      primary_location: { source: { issn: ["1234-5678"], type: "repository" } },
      biblio: { first_page: "1", last_page: "1" },
      referenced_works: ["https://openalex.org/W1"],
    }),
    {
      openAccess: true,
      pdfUrl: "https://example.org/a.pdf",
      retracted: true,
      citations: 0,
      language: "es",
      fieldsOfStudy: ["Math", "Engineering"],
      subjects: ["Analysis"],
      funders: ["Agency"],
      issn: "1234-5678",
      sourceType: "repository",
      pageCount: 1,
    },
  );
});

test("OpenAlex nulls, wrong types and blank PDF do not become assertions", () => {
  assert.deepEqual(
    fields("openalex", {
      open_access: { is_oa: null },
      is_retracted: "false",
      best_oa_location: { pdf_url: " " },
      cited_by_count: null,
      topics: [null],
      funders: [null],
      primary_location: { source: null },
    }),
    {},
  );
});

test("Crossref hand-written reference, retraction, licence and other descriptors", () => {
  // Hand-written item: live search fixtures have no reference array.
  assert.deepEqual(
    fields("crossref", {
      "is-referenced-by-count": 12,
      language: "en",
      subject: ["Math"],
      funder: [{ name: "Agency" }, { name: "Agency" }],
      ISSN: ["1234-5678", "8765-4321"],
      type: "journal-article",
      page: "10-12",
      link: [
        { "content-type": "text/html", URL: "https://example.org" },
        { "content-type": "application/pdf", URL: "https://example.org/first.pdf" },
        { "content-type": "application/pdf", URL: "https://example.org/second.pdf" },
      ],
      license: [{ URL: "https://creativecommons.org/licenses/by/4.0/", "content-version": "vor" }],
      "updated-by": [{ type: "retraction" }],
      reference: [{ DOI: "10.1234/UPPER" }, { DOI: 7 }, {}],
    }),
    {
      citations: 12,
      language: "en",
      subjects: ["Math"],
      keywords: ["Math"],
      funders: ["Agency"],
      issn: "1234-5678",
      sourceType: "journal",
      pageCount: 3,
      pdfUrl: "https://example.org/first.pdf",
      openAccess: true,
      retracted: true,
      referenceDois: ["10.1234/UPPER"],
      entryType: "journal-article",
      pages: "10-12",
    },
  );
});

test("Crossref non-CC, non-vor and unrelated updates never assert false", () => {
  for (const license of [
    [{ URL: "https://example.org/license", "content-version": "vor" }],
    [{ URL: "https://creativecommons.org/licenses/by/4.0/", "content-version": "am" }],
    [{ URL: "https://example.org/creativecommons.org/license", "content-version": "vor" }],
  ]) {
    assert.deepEqual(
      fields("crossref", { license, "updated-by": [{ type: "correction" }], reference: [] }),
      {},
    );
  }
});

test("a work that its journal withdrew or removed is marked like a retracted one", () => {
  for (const [type, retracted] of Object.entries({
    withdrawal: true,
    Removal: true,
    "expression-of-concern": undefined,
    new_version: undefined,
  }))
    assert.equal(fields("crossref", { "updated-by": [{ type }] })?.retracted, retracted, type);
});

test("Crossref source types follow the declared type only", () => {
  for (const [type, sourceType] of Object.entries({
    "journal-article": "journal",
    "proceedings-article": "conference",
    "book-chapter": "book",
    book: "book",
    monograph: "book",
    "posted-content": "repository",
    report: "other",
  })) {
    assert.deepEqual(fields("crossref", { type }), { entryType: type, sourceType });
  }
});

test("page counts require plain ascending integers", () => {
  for (const [first, last] of [
    ["2", "1"],
    ["S1", "S3"],
    ["1.5", "3"],
    ["1", null],
    ["1e2", "103"],
  ]) {
    assert.equal(
      fields("openalex", { biblio: { first_page: first, last_page: last } })?.pageCount,
      undefined,
    );
    assert.equal(fields("crossref", { page: `${first}-${last}` })?.pageCount, undefined);
  }
  assert.equal(fields("crossref", { page: "7-7" })?.pageCount, 1);
});

test("real OpenAlex admission stores one dated descriptor for its first entry", async () => {
  const root = mkdtempSync(join(tmpdir(), "descriptor-adapters-a-"));
  try {
    const input = ingestProviderJson(openalex, { provider: "openalex" });
    const outcome = await admitImport({
      ...input,
      entries: input.entries.slice(0, 1),
      root,
      importId: "I-0001",
      state: loadLibraryState(root),
      actor: { id: "test" },
      ts: "2026-01-01T00:00:00Z",
    });
    assert.equal(outcome.accepted, true, outcome.problems.join(";"));
    assert.equal(outcome.counts.descriptors, 1);
    const descriptors = loadCatalogState(root).state.descriptors;
    assert.equal(descriptors.length, 1);
    assert.equal(descriptors[0]?.provider, "openalex");
    assert.equal(descriptors[0]?.fields.openAccess, false);
    assert.equal(descriptors[0]?.fields.citations, 1948);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("OpenAlex: every open location's PDF becomes a candidate address, the best first and none twice (#155)", () => {
  assert.deepEqual(
    fields("openalex", {
      best_oa_location: { is_oa: true, pdf_url: "https://a.org/best.pdf" },
      locations: [
        { is_oa: true, pdf_url: "https://a.org/best.pdf" },
        { is_oa: true, pdf_url: " https://repo.org/copy.pdf " },
        { is_oa: false, pdf_url: "https://closed.org/x.pdf" },
        { is_oa: true, pdf_url: null },
        { is_oa: true, pdf_url: "https://other.org/y.pdf" },
      ],
    }),
    {
      pdfUrl: "https://a.org/best.pdf",
      morePdfUrls: ["https://repo.org/copy.pdf", "https://other.org/y.pdf"],
    },
  );
});

test("describeSource offers the extra open-location addresses after the best one (#155)", async () => {
  const { describeSource } = await import("./index.js");
  const base = {
    recordVersion: "library-record.v1",
    sourceId: "S-0001",
    provider: "openalex",
    asOf: "2026-10-25",
    provenance: { importId: "I-0001", origin: "openalex" },
  };
  const view = describeSource(
    [
      {
        ...base,
        id: "D-0001",
        fields: { pdfUrl: "https://a.org/best.pdf", morePdfUrls: ["https://repo.org/copy.pdf"] },
      },
    ] as never,
    "S-0001",
  );
  assert.deepEqual(view.pdfUrls.map((u: { url: string }) => u.url).sort(), [
    "https://a.org/best.pdf",
    "https://repo.org/copy.pdf",
  ]);
});
