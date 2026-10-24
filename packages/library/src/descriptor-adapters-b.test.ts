import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  admitImport,
  type IngestedFields,
  ingestProviderAtom,
  ingestProviderJson,
  ingestProviderXml,
  loadCatalogState,
  loadLibraryState,
} from "./index.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../src/fixtures/live/${name}`, import.meta.url), "utf8");
const descriptors = [
  "pdfUrl",
  "openAccess",
  "retracted",
  "citations",
  "fieldsOfStudy",
  "subjects",
  "language",
  "funders",
  "issn",
  "sourceType",
  "pageCount",
  "comments",
  "referenceDois",
  "citedByDois",
] as const;
function onlyDescriptors(fields: IngestedFields) {
  return Object.fromEntries(
    descriptors.filter((key) => key in fields).map((key) => [key, fields[key]]),
  );
}
function json(
  provider: "semanticscholar" | "scopus" | "ieee" | "wos",
  item: Record<string, unknown>,
) {
  const payload =
    provider === "scopus"
      ? { "search-results": { entry: [item] } }
      : provider === "ieee"
        ? { articles: [item] }
        : provider === "wos"
          ? { hits: [item] }
          : { data: [item] };
  const result = ingestProviderJson(JSON.stringify(payload), { provider });
  assert.deepEqual(result.problems, []);
  assert.equal(result.entries.length, 1);
  return result.entries[0]?.fields as IngestedFields;
}
const xml = (body: string) =>
  ingestProviderXml(
    `<PubmedArticleSet><PubmedArticle><ArticleTitle>A work</ArticleTitle>${body}</PubmedArticle></PubmedArticleSet>`,
    { provider: "pubmed" },
  ).entries[0]?.fields as IngestedFields;

test("real arXiv records carry PDF links, distinct categories and comments", () => {
  const result = ingestProviderAtom(fixture("arxiv.xml"));
  assert.deepEqual(result.problems, []);
  assert.equal(result.entries.length, 2);
  for (const [i, id, comments] of [
    [
      0,
      "gr-qc/0411112v2",
      "12 pages, 9 figures, Modified in response to reviewer suggestions, added figure, added references. Accepted for publication in J. Comp. Phys",
    ],
    [1, "gr-qc/0508110v2", "31 pages, 15 figures; replaced with published version"],
  ] as const) {
    assert.deepEqual(onlyDescriptors(result.entries[i]?.fields ?? {}), {
      pdfUrl: `https://arxiv.org/pdf/${id}`,
      openAccess: true,
      subjects: ["gr-qc"],
      comments,
      sourceType: "repository",
    });
  }
});

test("arXiv deduplicates categories and reads PDF attributes regardless of order", () => {
  const result = ingestProviderAtom(
    `<feed><entry><title>A work</title><link title='pdf' href='https://example.org/a?x=1&amp;y=2'/><category term='math.NA'/><category term="math.NA"/><category term="cs.NA"/></entry></feed>`,
  );
  assert.deepEqual(onlyDescriptors(result.entries[0]?.fields ?? {}), {
    pdfUrl: "https://example.org/a?x=1&y=2",
    openAccess: true,
    subjects: ["math.NA", "cs.NA"],
    sourceType: "repository",
  });
});

test("arXiv without optional keys keeps them absent and preserves bibliographic fields", () => {
  const result = ingestProviderAtom(
    "<feed><entry><title>A work</title><id>http://arxiv.org/abs/2101.00001</id></entry></feed>",
  );
  assert.deepEqual(result.entries[0]?.fields, {
    title: "A work",
    arxiv: "2101.00001",
    url: "http://arxiv.org/abs/2101.00001",
    providerId: "2101.00001",
    openAccess: true,
    sourceType: "repository",
  });
});

test("real Semantic Scholar carries one PDF but none of the newly requested fields", () => {
  const result = ingestProviderJson(fixture("semanticscholar.json"), {
    provider: "semanticscholar",
  });
  assert.equal(result.entries.length, 2);
  assert.deepEqual(onlyDescriptors(result.entries[0]?.fields ?? {}), {
    pdfUrl: "https://onlinelibrary.wiley.com/doi/pdfdirect/10.1155/2018/3721258",
  });
  assert.deepEqual(onlyDescriptors(result.entries[1]?.fields ?? {}), {});
});

test("Semantic Scholar maps explicit false, zero, fields, journal pages and PDF", () => {
  const fields = json("semanticscholar", {
    title: "A work",
    isOpenAccess: false,
    citationCount: 0,
    fieldsOfStudy: ["Mathematics"],
    publicationTypes: ["JournalArticle"],
    journal: { pages: "10-12" },
    openAccessPdf: { url: "https://example.org/a.pdf" },
  });
  assert.deepEqual(onlyDescriptors(fields), {
    openAccess: false,
    citations: 0,
    fieldsOfStudy: ["Mathematics"],
    sourceType: "journal",
    pageCount: 3,
    pdfUrl: "https://example.org/a.pdf",
  });
  assert.equal(json("semanticscholar", { isOpenAccess: true }).openAccess, true);
});

for (const [type, expected] of [
  ["JournalArticle", "journal"],
  ["Conference", "conference"],
  ["Book", "book"],
  ["BookSection", "book"],
  ["Other", undefined],
] as const) {
  test(`Semantic Scholar publication type ${type}`, () => {
    assert.equal(json("semanticscholar", { publicationTypes: [type] }).sourceType, expected);
  });
}

test("real PubMed records carry language, ISSN, full page ranges and reference DOIs, not MeSH, grants or retraction", () => {
  const result = ingestProviderXml(fixture("pubmed.xml"), { provider: "pubmed" });
  assert.equal(result.entries.length, 2);
  for (const [i, count, references, first, last] of [
    [0, 30, 22, "10.1007/s00211-003-0492-7", "10.1016/j.apnum.2016.11.005"],
    [1, 37, 30, "10.1016/j.camwa.2013.05.015", "10.1016/j.camwa.2016.11.013"],
  ] as const) {
    const fields = result.entries[i]?.fields ?? {};
    assert.equal(fields.referenceDois?.length, references);
    assert.equal(fields.referenceDois?.[0], first);
    assert.equal(fields.referenceDois?.at(-1), last);
    assert.deepEqual(onlyDescriptors(fields), {
      language: "eng",
      issn: "0029-599X",
      sourceType: "journal",
      pageCount: count,
      referenceDois: fields.referenceDois,
    });
    assert.notEqual(fields.doi, first, "reference DOI is not the article DOI");
  }
});

test("PubMed reads first language/ISSN, distinct MeSH and grant agencies, and explicit retraction only", () => {
  const fields =
    xml(`<Language>eng</Language><Language>fre</Language><ISSN>first</ISSN><ISSN>second</ISSN>
    <MeshHeadingList><MeshHeading><DescriptorName>A &amp; B</DescriptorName></MeshHeading><MeshHeading><DescriptorName>A &amp; B</DescriptorName></MeshHeading></MeshHeadingList>
    <GrantList><Grant><Agency>Agency</Agency></Grant><Grant><Agency>Agency</Agency></Grant></GrantList><Agency>Not a grant</Agency>
    <PublicationType>Retracted Publication</PublicationType><MedlinePgn>1-1</MedlinePgn>
    <ArticleId IdType="doi">10.1234/self</ArticleId><ReferenceList><Reference><ArticleId IdType="doi">10.1234/ref</ArticleId><ArticleId IdType="pubmed">123</ArticleId></Reference></ReferenceList>`);
  assert.deepEqual(onlyDescriptors(fields), {
    language: "eng",
    issn: "first",
    subjects: ["A & B"],
    funders: ["Agency"],
    retracted: true,
    pageCount: 1,
    referenceDois: ["10.1234/ref"],
    sourceType: "journal",
  });
  assert.deepEqual(
    onlyDescriptors(xml("<PublicationType>Retraction of Publication</PublicationType>")),
    { sourceType: "journal" },
  );
});

test("real Scopus records carry zero citations, true/false access, ISSN and journal, but null page ranges", () => {
  const result = ingestProviderJson(fixture("scopus.json"), { provider: "scopus" });
  assert.equal(result.entries.length, 2);
  assert.deepEqual(
    result.entries.map((e) => onlyDescriptors(e.fields)),
    [
      { citations: 0, openAccess: true, issn: "16797817", sourceType: "journal" },
      { citations: 0, openAccess: false, issn: "03770427", sourceType: "journal" },
    ],
  );
});

for (const [type, expected] of [
  ["Journal", "journal"],
  ["Conference Proceeding", "conference"],
  ["Book", "book"],
  ["Book Series", "book"],
  ["Other", undefined],
] as const) {
  test(`Scopus aggregation ${type} and electronic ISSN fallback`, () => {
    const fields = json("scopus", {
      "prism:aggregationType": type,
      "prism:eIssn": "e-issn",
      "citedby-count": "12",
      "prism:pageRange": "20-24",
    });
    assert.equal(fields.sourceType, expected);
    assert.equal(fields.issn, "e-issn");
    assert.equal(fields.citations, 12);
    assert.equal(fields.pageCount, 5);
  });
}

test("UNVERIFIED IEEE documented shape maps PDF, open access, citations, ISSN and page endpoints", () => {
  const fields = json("ieee", {
    pdf_url: "https://example.org/a.pdf",
    access_type: "OPEN_ACCESS",
    citing_paper_count: 0,
    issn: "1234",
    content_type: "Journals",
    start_page: "10",
    end_page: "12",
  });
  assert.deepEqual(onlyDescriptors(fields), {
    pdfUrl: "https://example.org/a.pdf",
    openAccess: true,
    citations: 0,
    issn: "1234",
    sourceType: "journal",
    pageCount: 3,
  });
  for (const [type, expected] of [
    ["Conferences", "conference"],
    ["Books", "book"],
    ["Other", undefined],
  ] as const) {
    const fields = json("ieee", { content_type: type, access_type: "LOCKED" });
    assert.equal(fields.sourceType, expected);
    assert.equal("openAccess" in fields, false);
  }
});

test("UNVERIFIED Web of Science documented shape selects WOS citations and source page count", () => {
  const fields = json("wos", {
    citations: [
      { db: "OTHER", count: 99 },
      { db: "WOS", count: 0 },
    ],
    identifiers: { issn: "1234" },
    types: ["Article"],
    source: { pages: { count: 7 } },
  });
  assert.deepEqual(onlyDescriptors(fields), {
    citations: 0,
    issn: "1234",
    sourceType: "journal",
    pageCount: 7,
  });
  for (const [type, expected] of [
    ["Proceedings Paper", "conference"],
    ["Book", "book"],
    ["Other", undefined],
  ] as const) {
    assert.equal(json("wos", { sourceTypes: [type] }).sourceType, expected);
    assert.equal(json("wos", { types: [type] }).sourceType, expected);
  }
  assert.equal(json("wos", { citations: [{ db: "OTHER", count: 99 }] }).citations, undefined);
});

for (const provider of ["semanticscholar", "scopus", "ieee", "wos"] as const) {
  test(`${provider === "ieee" || provider === "wos" ? "UNVERIFIED " : ""}${provider}: absent descriptors stay absent and legacy title survives`, () => {
    assert.deepEqual(json(provider, { [provider === "scopus" ? "dc:title" : "title"]: "A work" }), {
      title: "A work",
    });
  });
}

test("plain integer page ranges only: no shortened, prefixed, reversed, decimal or missing endpoints", () => {
  for (const pages of ["123-9", "S1-S9", "1.5-3", "5-2", "12", "1-", "1-2,4-5"]) {
    assert.equal(json("semanticscholar", { journal: { pages } }).pageCount, undefined);
    assert.equal(json("scopus", { "prism:pageRange": pages }).pageCount, undefined);
    assert.equal(xml(`<MedlinePgn>${pages}</MedlinePgn>`).pageCount, undefined);
  }
  for (const [start_page, end_page] of [
    ["S1", "S2"],
    ["5", "2"],
    ["1.5", "3"],
    ["1", undefined],
  ]) {
    assert.equal(json("ieee", { start_page, end_page }).pageCount, undefined);
  }
  assert.equal(json("ieee", { start_page: 1, end_page: 1 }).pageCount, 1);
});

test("real arXiv admission creates one descriptor per admitted fixture entry with PDF and open access", async () => {
  const root = mkdtempSync(join(tmpdir(), "adapter-descriptors-b-"));
  try {
    const ingested = ingestProviderAtom(fixture("arxiv.xml"));
    const result = await admitImport({
      ...ingested,
      entries: ingested.entries.slice(0, 1),
      root,
      importId: "I-0001",
      state: loadLibraryState(root),
      actor: { id: "test" },
      ts: "2026-01-01T00:00:00Z",
    });
    assert.equal(result.accepted, true, result.problems.join(";"));
    assert.equal(result.counts.sources, 1);
    assert.equal(result.counts.descriptors, 1);
    const stored = loadCatalogState(root).state.descriptors;
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.provider, "arxiv");
    assert.equal(stored[0]?.fields.pdfUrl, "https://arxiv.org/pdf/gr-qc/0411112v2");
    assert.equal(stored[0]?.fields.openAccess, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
