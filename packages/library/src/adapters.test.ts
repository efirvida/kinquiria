/**
 * RIS, CSL-JSON, recorded provider payload and extracted-reference adapters.
 *
 * Each route keeps the raw text, the declared values and the problems it found.
 * A recorded provider response is used exactly like a live one would be; the
 * provider and the retrieval facts travel with the payload, and a partial or
 * empty response is never read as "no citations" (ADR-0005).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ingest,
  ingestCslJson,
  ingestExtractedReferences,
  ingestProviderJson,
  ingestRis,
  isProviderPage,
} from "./adapters.js";
import { hashText } from "./ingest.js";

const RIS_SAMPLE = `TY  - JOUR
ID  - jeon2015
AU  - Jeon, H. M.
AU  - Lee, Y.
TI  - A Hybrid Finite Element Formulation
JO  - Computers & Structures
PY  - 2015
VL  - 151
SP  - 1
EP  - 14
DO  - 10.1016/j.compstruc.2014.12.003
KW  - finite elements
KW  - plates
ER  - 

TY  - CONF
AU  - Smith, A.
TI  - Another Paper
T2  - Proceedings of Something
PY  - 2024/06/01
ER  - 
`;

describe("ris ingest", () => {
  const result = ingestRis(RIS_SAMPLE, { inputName: "refs.ris" });

  it("records format, adapter version, payload hash and input name", () => {
    assert.equal(result.format, "ris");
    assert.equal(result.adapterVersion, "adapter.ris.v2");
    assert.equal(result.payloadHash, hashText(RIS_SAMPLE));
    assert.equal(result.inputName, "refs.ris");
    assert.deepEqual(result.problems, []);
  });

  it("splits terminated records into ordered entries with raw text", () => {
    assert.equal(result.entries.length, 2);
    assert.deepEqual(
      result.entries.map((entry) => [entry.position, entry.key]),
      [
        [0, "jeon2015"],
        [1, undefined],
      ],
    );
    assert.ok(result.entries[0]?.raw.startsWith("TY  - JOUR"));
    assert.equal(result.entries[0]?.rawHash, hashText(result.entries[0]?.raw ?? ""));
  });

  it("keeps declared author order and maps the declared fields", () => {
    const jeon = result.entries[0];
    assert.deepEqual(jeon?.fields.authors, ["Jeon, H. M.", "Lee, Y."]);
    assert.equal(jeon?.fields.title, "A Hybrid Finite Element Formulation");
    assert.equal(jeon?.fields.container, "Computers & Structures");
    assert.equal(jeon?.fields.year, "2015");
    assert.equal(jeon?.fields.volume, "151");
    assert.equal(jeon?.fields.pages, "1-14");
    assert.equal(jeon?.fields.doi, "10.1016/j.compstruc.2014.12.003");
    assert.deepEqual(jeon?.fields.keywords, ["finite elements", "plates"]);
    assert.equal(jeon?.fields.entryType, "JOUR");
  });

  it("takes the year out of a full RIS date and uses the secondary title as container", () => {
    const smith = result.entries[1];
    assert.equal(smith?.fields.year, "2024/06/01");
    assert.equal(smith?.fields.container, "Proceedings of Something");
  });

  it("reports a record without a title instead of dropping it", () => {
    const result = ingestRis("TY  - JOUR\nAU  - Doe, J.\nER  - \n");
    assert.equal(result.entries.length, 1);
    assert.deepEqual(result.entries[0]?.problems, ["entry has no title"]);
  });

  it("reports an unterminated record and keeps the terminated ones", () => {
    const result = ingestRis("TY  - JOUR\nTI  - Fine\nER  - \nTY  - JOUR\nTI  - Lost\n");
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]?.fields.title, "Fine");
    assert.equal(result.problems.length, 1);
    assert.match(result.problems[0] ?? "", /unterminated record at offset/);
  });
});

describe("csl-json ingest", () => {
  const payload = JSON.stringify([
    {
      id: "smith24",
      type: "article-journal",
      title: "Another Paper",
      author: [
        { family: "Smith", given: "A." },
        { family: "Doe", given: "B." },
      ],
      issued: { "date-parts": [[2024]] },
      "container-title": "Proceedings of Something",
      DOI: "10.1000/xyz",
      keyword: "alpha, beta",
      URL: "https://example.org/smith",
    },
  ]);

  it("reads one entry per item with the item id as the import-scoped key", () => {
    const result = ingestCslJson(payload);
    assert.equal(result.format, "csl-json");
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]?.key, "smith24");
    assert.equal(result.entries[0]?.fields.entryType, "article-journal");
  });

  it("rebuilds author names in declared order and maps dates, container and keywords", () => {
    const fields = ingestCslJson(payload).entries[0]?.fields;
    assert.deepEqual(fields?.authors, ["Smith, A.", "Doe, B."]);
    assert.equal(fields?.year, "2024");
    assert.equal(fields?.container, "Proceedings of Something");
    assert.equal(fields?.doi, "10.1000/xyz");
    assert.deepEqual(fields?.keywords, ["alpha", "beta"]);
  });

  it("reports an item without a title and keeps the rest", () => {
    const result = ingestCslJson(JSON.stringify([{ id: "x" }, { id: "y", title: "T" }]));
    assert.equal(result.entries.length, 2);
    assert.deepEqual(result.entries[0]?.problems, ["entry has no title"]);
    assert.deepEqual(result.entries[1]?.problems, []);
  });

  it("reports invalid JSON and non-array payloads without throwing", () => {
    const invalid = ingestCslJson("{not json");
    assert.deepEqual(invalid.entries, []);
    assert.equal(invalid.problems.length, 1);
    assert.match(invalid.problems[0] ?? "", /payload is not valid JSON/);
    const object = ingestCslJson('{"id":"x"}');
    assert.deepEqual(object.entries, []);
    assert.match(object.problems[0] ?? "", /must be a JSON array/);
  });
});

describe("recorded provider payload", () => {
  const crossref = JSON.stringify({
    status: "ok",
    message: {
      items: [
        {
          DOI: "10.1000/abc",
          title: ["A Hybrid Finite Element Formulation"],
          author: [{ family: "Jeon", given: "H. M." }],
          issued: { "date-parts": [[2015]] },
          "container-title": ["Computers & Structures"],
          type: "journal-article",
          subject: ["Finite elements"],
          URL: "https://doi.org/10.1000/abc",
        },
      ],
    },
  });

  it("keeps the provider and reads items from the recorded response", () => {
    const result = ingestProviderJson(crossref, { provider: "crossref" });
    assert.equal(result.format, "provider-json");
    assert.equal(result.provider, "crossref");
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]?.fields.doi, "10.1000/abc");
    assert.equal(result.entries[0]?.fields.providerId, "10.1000/abc");
    assert.deepEqual(result.entries[0]?.fields.authors, ["Jeon, H. M."]);
    assert.equal(result.entries[0]?.fields.year, "2015");
    assert.deepEqual(result.entries[0]?.fields.keywords, ["Finite elements"]);
  });

  it("reads an OpenAlex response and keeps the record id", () => {
    const openalex = JSON.stringify({
      results: [
        {
          id: "https://openalex.org/W2741809807",
          display_name: "Another Paper",
          publication_year: 2024,
          doi: "https://doi.org/10.1000/xyz",
          authorships: [{ author: { display_name: "Smith, A." } }],
          primary_location: { source: { display_name: "Proceedings" } },
          type: "article",
          keywords: [{ display_name: "alpha" }],
        },
      ],
    });
    const result = ingestProviderJson(openalex, { provider: "openalex" });
    assert.equal(result.entries[0]?.fields.providerId, "W2741809807");
    assert.equal(result.entries[0]?.fields.title, "Another Paper");
    assert.equal(result.entries[0]?.fields.year, "2024");
    assert.deepEqual(result.entries[0]?.fields.authors, ["Smith, A."]);
    assert.deepEqual(result.entries[0]?.fields.keywords, ["alpha"]);
    assert.equal(result.entries[0]?.fields.url, undefined); // OpenAlex's page is not the article's
  });

  it("tells a provider's record page from an article's address", () => {
    assert.equal(isProviderPage("https://openalex.org/W4411706829"), true);
    assert.equal(isProviderPage("https://www.semanticscholar.org/paper/abc"), true);
    assert.equal(isProviderPage("https://api.openalex.org/works/W1"), true);
    assert.equal(isProviderPage("https://wes.copernicus.org/articles/11/2053/2026/"), false);
    assert.equal(isProviderPage("https://notopenalex.org/x"), false);
  });

  it("records the article's landing page as its address, not the provider's record", () => {
    const payload = JSON.stringify({
      results: [
        {
          id: "https://openalex.org/W4411706829",
          display_name: "Virtual sensing",
          doi: "https://doi.org/10.5194/wes-11-2053-2026",
          primary_location: {
            landing_page_url: "https://wes.copernicus.org/articles/11/2053/2026/",
            source: { display_name: "Wind Energy Science" },
          },
        },
      ],
    });
    const fields = ingestProviderJson(payload, { provider: "openalex" }).entries[0]?.fields;
    assert.equal(fields?.url, "https://wes.copernicus.org/articles/11/2053/2026/");
    assert.equal(fields?.container, "Wind Energy Science");
    assert.equal(fields?.providerId, "W4411706829");
  });

  it("reconstructs OpenAlex abstracts in position order without changing raw input or metadata", () => {
    const item = {
      id: "https://openalex.org/W1",
      display_name: "A paper",
      doi: "https://doi.org/10.1000/a",
      abstract_inverted_index: { evidence: [1, 3], Some: [0], supports: [2] },
    };
    const payload = JSON.stringify({ results: [item] });
    const result = ingestProviderJson(payload, { provider: "openalex" });
    assert.deepEqual(result.problems, []);
    assert.equal(result.payloadHash, hashText(payload));
    assert.equal(result.coverage?.returned, 1);
    assert.equal(result.entries[0]?.raw, JSON.stringify(item));
    assert.equal(result.entries[0]?.rawHash, hashText(JSON.stringify(item)));
    assert.deepEqual(result.entries[0]?.fields, {
      title: "A paper",
      doi: "10.1000/a",
      providerId: "W1",
      openalex: "W1",
      abstract: "Some evidence supports evidence",
    });
  });

  it("omits absent or malformed OpenAlex inverted abstracts without inventing partial text", () => {
    for (const index of [
      undefined,
      null,
      {},
      [],
      "text",
      { bad: "0" },
      { bad: [-1] },
      { bad: [0.5] },
      { bad: [1] },
      { a: [0], b: [0] },
      { bad: [Number.MAX_SAFE_INTEGER] },
    ]) {
      const result = ingestProviderJson(
        JSON.stringify({ results: [{ title: "A", abstract_inverted_index: index }] }),
        { provider: "openalex" },
      );
      assert.equal(result.entries[0]?.fields.abstract, undefined);
      assert.equal(result.entries[0]?.fields.title, "A");
      assert.deepEqual(result.problems, []);
    }
  });

  it("keeps a zero-result response as a coverage fact, not as an empty claim", () => {
    const result = ingestProviderJson(JSON.stringify({ status: "ok", message: { items: [] } }), {
      provider: "crossref",
    });
    assert.deepEqual(result.entries, []);
    assert.deepEqual(result.problems, []);
    assert.equal(result.coverage?.returned, 0);
  });

  it("reports an unreadable payload without throwing", () => {
    const result = ingestProviderJson("<html>error</html>", { provider: "crossref" });
    assert.deepEqual(result.entries, []);
    assert.match(result.problems[0] ?? "", /payload is not valid JSON/);
  });
});

describe("extracted references", () => {
  const payload = JSON.stringify({
    document: "jeon2015",
    references: [
      {
        position: 2,
        rawText:
          "Jeon, H. M., Lee, Y., Bathe, K.-J. (2015). A hybrid finite element formulation. Computers & Structures, 151, 1-14.",
        doi: "10.1016/j.compstruc.2014.12.003",
      },
      { position: 3, rawText: "Smith, A. (2024). Another paper." },
    ],
  });

  it("keeps each mention's raw text and declared position without inventing a key", () => {
    const result = ingestExtractedReferences(payload);
    assert.equal(result.format, "extracted-references");
    assert.deepEqual(
      result.entries.map((entry) => [entry.position, entry.key]),
      [
        [2, undefined],
        [3, undefined],
      ],
    );
    assert.ok(result.entries[0]?.fields.title === undefined);
    assert.equal(result.entries[0]?.fields.doi, "10.1016/j.compstruc.2014.12.003");
  });

  it("does not report a missing citekey, which this route never has", () => {
    const result = ingestExtractedReferences(payload);
    assert.deepEqual(result.entries[1]?.problems, []);
  });

  it("reports a reference without text and a non-array payload", () => {
    const empty = ingestExtractedReferences(JSON.stringify({ references: [{ position: 0 }] }));
    assert.deepEqual(empty.entries[0]?.problems, ["reference has no text"]);
    const notArray = ingestExtractedReferences(JSON.stringify({ document: "x" }));
    assert.match(notArray.problems[0] ?? "", /must be a JSON array/);
  });
});

describe("format dispatcher", () => {
  it("routes every supported format to its adapter", () => {
    assert.equal(ingest("bibtex", "@misc{k, title = {T}}").format, "bibtex");
    assert.equal(ingest("ris", "TY  - JOUR\nTI  - T\nER  - \n").format, "ris");
    assert.equal(ingest("csl-json", "[]").format, "csl-json");
    assert.equal(
      ingest("extracted-references", '{"references":[]}').format,
      "extracted-references",
    );
    assert.equal(ingest("provider-json", "{}", { provider: "crossref" }).format, "provider-json");
  });
});
