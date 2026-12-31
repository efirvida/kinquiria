/**
 * Recorded-shape payloads for the providers beyond OpenAlex and Crossref. The
 * fixtures follow each provider's documented response shape; none is a live
 * capture, and these tests do not show a provider still answers this way.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ingest,
  ingestProviderAtom,
  ingestProviderJson,
  ingestProviderXml,
  PROVIDER,
} from "./adapters.js";

const ARXIV = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/">
  <opensearch:totalResults>2</opensearch:totalResults>
  <entry>
    <id>http://arxiv.org/abs/2101.00001v2</id>
    <published>2021-01-04T10:00:00Z</published>
    <title>Adaptive  mesh
      refinement &amp; error</title>
    <summary>We study meshes.</summary>
    <author><name>Ada Lovelace</name></author>
    <author><name>Charles Babbage</name></author>
    <arxiv:doi>10.1000/xyz</arxiv:doi>
    <category term="math.NA"/>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/hep-th/9901001v1</id>
    <published>1999-01-01T00:00:00Z</published>
    <title>An old identifier</title>
    <author><name>Emmy Noether</name></author>
  </entry>
</feed>`;

describe("arXiv Atom", () => {
  const result = ingestProviderAtom(ARXIV, { provider: PROVIDER.arxiv });

  it("reads entries with declared values and collapses title whitespace", () => {
    assert.equal(result.format, "provider-atom");
    assert.equal(result.provider, "arxiv");
    assert.equal(result.coverage?.returned, 2);
    const first = result.entries[0]?.fields;
    assert.equal(first?.title, "Adaptive mesh refinement & error");
    assert.deepEqual(first?.authors, ["Ada Lovelace", "Charles Babbage"]);
    assert.equal(first?.year, "2021");
    assert.equal(first?.arxiv, "2101.00001v2");
    assert.equal(first?.doi, "10.1000/xyz");
    assert.equal(first?.abstract, "We study meshes.");
    assert.equal(first?.providerId, "2101.00001v2");
  });

  it("keeps old-style identifiers and tolerates a missing abstract", () => {
    const second = result.entries[1]?.fields;
    assert.equal(second?.arxiv, "hep-th/9901001v1");
    assert.equal(second?.abstract, undefined);
  });

  it("is not stopped by a number that is no character, and leaves it as it was written", () => {
    const odd = ingestProviderAtom(ARXIV.replaceAll("</title>", " &#x110000;</title>"), {
      provider: PROVIDER.arxiv,
    });
    assert.match(String(odd.entries[0]?.fields.title), /error &#x110000;$/);
  });

  it("reports a payload that is not an Atom feed instead of reading it as empty", () => {
    const bad = ingestProviderAtom("<html>rate limited</html>", { provider: PROVIDER.arxiv });
    assert.equal(bad.entries.length, 0);
    assert.match(bad.problems[0] ?? "", /not an Atom feed/);
  });

  it("routes through ingest() by format", () => {
    assert.equal(ingest("provider-atom", ARXIV, { provider: PROVIDER.arxiv }).entries.length, 2);
  });
});

const fixtures: [string, string, string, Record<string, unknown>][] = [
  [
    "semanticscholar",
    JSON.stringify({
      total: 1,
      data: [
        {
          paperId: "abc",
          title: "Mesh refinement",
          year: 2019,
          venue: "J. Comp",
          abstract: "Abs.",
          authors: [{ authorId: "1", name: "Ada Lovelace" }],
          externalIds: { DOI: "10.1/aaa", ArXiv: "2101.00001" },
          url: "https://www.semanticscholar.org/paper/abc",
        },
      ],
    }),
    "Mesh refinement",
    {
      year: "2019",
      doi: "10.1/aaa",
      arxiv: "2101.00001",
      container: "J. Comp",
      providerId: "abc",
      abstract: "Abs.",
    },
  ],
  [
    "pubmed",
    JSON.stringify({
      result: {
        uids: ["123"],
        123: {
          uid: "123",
          title: "A trial.",
          pubdate: "2020 Jan 5",
          fulljournalname: "The Journal",
          source: "J",
          authors: [
            { name: "Smith J", authtype: "Author" },
            { name: "Lee K", authtype: "Author" },
          ],
          articleids: [
            { idtype: "pubmed", value: "123" },
            { idtype: "doi", value: "10.2/bbb" },
          ],
        },
      },
    }),
    "A trial",
    { year: "2020", doi: "10.2/bbb", container: "The Journal", providerId: "123" },
  ],
  [
    "ieee",
    JSON.stringify({
      total_records: 1,
      articles: [
        {
          article_number: "9000001",
          title: "Wireless meshes",
          publication_year: 2022,
          publication_title: "IEEE Trans.",
          doi: "10.1109/x.2022.1",
          abstract: "Abs.",
          authors: { authors: [{ full_name: "Grace Hopper" }] },
          html_url: "https://ieeexplore.ieee.org/document/9000001",
        },
      ],
    }),
    "Wireless meshes",
    {
      year: "2022",
      doi: "10.1109/x.2022.1",
      container: "IEEE Trans.",
      providerId: "9000001",
      abstract: "Abs.",
    },
  ],
  [
    "scopus",
    JSON.stringify({
      "search-results": {
        "opensearch:totalResults": "1",
        entry: [
          {
            "dc:identifier": "SCOPUS_ID:85000001",
            "dc:title": "Finite elements",
            "dc:creator": "Zienkiewicz O.",
            "prism:publicationName": "Int. J. Num. Meth.",
            "prism:coverDate": "2018-05-01",
            "prism:doi": "10.3/ccc",
          },
        ],
      },
    }),
    "Finite elements",
    {
      year: "2018",
      doi: "10.3/ccc",
      container: "Int. J. Num. Meth.",
      providerId: "SCOPUS_ID:85000001",
    },
  ],
  [
    "wos",
    JSON.stringify({
      metadata: { total: 1 },
      hits: [
        {
          uid: "WOS:000123",
          title: "Spectral methods",
          source: { sourceTitle: "SIAM J.", publishYear: 2017 },
          names: { authors: [{ displayName: "Trefethen, L" }] },
          identifiers: { doi: "10.4/ddd" },
          keywords: { authorKeywords: ["spectral", "pde"] },
        },
      ],
    }),
    "Spectral methods",
    {
      year: "2017",
      doi: "10.4/ddd",
      container: "SIAM J.",
      providerId: "WOS:000123",
      keywords: ["spectral", "pde"],
    },
  ],
];

describe("keyed and further providers (JSON)", () => {
  for (const [provider, payload, title, expected] of fixtures) {
    it(`${provider}: reads title, year, identifiers and container`, () => {
      const result = ingestProviderJson(payload, { provider: provider as never });
      assert.equal(result.provider, provider);
      assert.equal(result.entries.length, 1);
      assert.equal(result.coverage?.returned, 1);
      const fields = result.entries[0]?.fields as Record<string, unknown>;
      assert.equal(String(fields.title).replace(/\.$/, ""), title);
      for (const [key, value] of Object.entries(expected))
        assert.deepEqual(fields[key], value, `${provider}.${key}`);
    });

    it(`${provider}: an unexpected payload is reported, not read as empty`, () => {
      const result = ingestProviderJson(JSON.stringify({ error: "denied" }), {
        provider: provider as never,
      });
      assert.equal(result.entries.length, 0);
      assert.ok(result.problems.length > 0, "a problem must be recorded");
    });
  }

  it("a provider that answered with zero records is a coverage fact", () => {
    const result = ingestProviderJson(JSON.stringify({ total: 0, data: [] }), {
      provider: PROVIDER.semanticscholar,
    });
    assert.equal(result.coverage?.returned, 0);
    assert.deepEqual(result.problems, []);
  });
});

const PUBMED_XML = `<?xml version="1.0"?>
<PubmedArticleSet>
  <PubmedArticle>
    <MedlineCitation>
      <PMID Version="1">123</PMID>
      <Article>
        <Journal><JournalIssue><PubDate><Year>2020</Year><Month>Jan</Month></PubDate></JournalIssue><Title>The Journal</Title></Journal>
        <ArticleTitle>A trial of <i>meshes</i> &amp; grids.</ArticleTitle>
        <ELocationID EIdType="doi" ValidYN="Y">10.2/bbb</ELocationID>
        <Abstract>
          <AbstractText Label="BACKGROUND">Meshes matter.</AbstractText>
          <AbstractText Label="RESULTS">They help.</AbstractText>
        </Abstract>
        <AuthorList>
          <Author><LastName>Smith</LastName><ForeName>John</ForeName></Author>
          <Author><CollectiveName>The Mesh Group</CollectiveName></Author>
        </AuthorList>
      </Article>
      <KeywordList><Keyword>mesh</Keyword><Keyword>grid</Keyword></KeywordList>
    </MedlineCitation>
    <PubmedData><ArticleIdList><ArticleId IdType="pubmed">123</ArticleId><ArticleId IdType="pmc">PMC999</ArticleId></ArticleIdList></PubmedData>
  </PubmedArticle>
  <PubmedArticle>
    <MedlineCitation>
      <PMID>456</PMID>
      <Article>
        <Journal><JournalIssue><PubDate><MedlineDate>1998 Dec-1999 Jan</MedlineDate></PubDate></JournalIssue><Title>Old Journal</Title></Journal>
        <ArticleTitle>An old article</ArticleTitle>
      </Article>
    </MedlineCitation>
  </PubmedArticle>
</PubmedArticleSet>`;

describe("PubMed efetch XML", () => {
  const result = ingestProviderXml(PUBMED_XML, { provider: PROVIDER.pubmed });

  it("reads title, authors, year, journal, identifiers, keywords and the labelled abstract", () => {
    assert.equal(result.format, "provider-xml");
    assert.equal(result.coverage?.returned, 2);
    const first = result.entries[0]?.fields;
    assert.equal(first?.title, "A trial of meshes & grids.");
    assert.deepEqual(first?.authors, ["Smith, John", "The Mesh Group"]);
    assert.equal(first?.year, "2020");
    assert.equal(first?.container, "The Journal");
    assert.equal(first?.doi, "10.2/bbb");
    assert.equal(first?.providerId, "123");
    assert.deepEqual(first?.keywords, ["mesh", "grid"]);
    assert.equal(first?.abstract, "BACKGROUND: Meshes matter. RESULTS: They help.");
  });

  it("takes the first year of a MedlineDate range and tolerates a record with little in it", () => {
    const second = result.entries[1]?.fields;
    assert.equal(second?.year, "1998");
    assert.equal(second?.abstract, undefined);
    assert.equal(second?.providerId, "456");
  });

  it("reports a payload that is not a PubMed article set, and an NCBI error body", () => {
    assert.match(
      ingestProviderXml("<html>busy</html>", { provider: PROVIDER.pubmed }).problems[0] ?? "",
      /not a PubMed article set/,
    );
    const err = ingestProviderXml("<eFetchResult><ERROR>Invalid uid</ERROR></eFetchResult>", {
      provider: PROVIDER.pubmed,
    });
    assert.equal(err.entries.length, 0);
    assert.ok(err.problems.length > 0);
  });

  it("routes through ingest() by format", () => {
    assert.equal(
      ingest("provider-xml", PUBMED_XML, { provider: PROVIDER.pubmed }).entries.length,
      2,
    );
  });
});
