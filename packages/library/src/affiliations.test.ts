import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  admitImport,
  ingestProviderJson,
  loadCatalogState,
  loadLibraryState,
  validateAuthorshipRecord,
} from "./index.js";

const TS = "2026-10-24T12:00:00.000Z";
const ADA = "0000-0002-1825-0097";
const GRACE = "0000-0001-5109-3700";
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "affiliations-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const openalex = (works: unknown[]) => JSON.stringify({ results: works });
const work = (id: string, doi: string, authorships: unknown[]) => ({
  id: `https://openalex.org/${id}`,
  display_name: `Work ${id}`,
  publication_year: 2020,
  doi: `https://doi.org/${doi}`,
  authorships,
});
const authorship = (name: string, orcid: string | undefined, institutions: unknown[] = []) => ({
  author: { display_name: name, ...(orcid ? { orcid: `https://orcid.org/${orcid}` } : {}) },
  institutions,
});
const MIT = {
  display_name: "Massachusetts Institute of Technology",
  ror: "https://ror.org/042nb2s44",
  country_code: "US",
};

let importNo = 0;
async function admit(text: string, provider: "openalex" | "crossref" = "openalex") {
  const ingested = ingestProviderJson(text, { provider });
  importNo++;
  const out = await admitImport({
    root,
    importId: `I-${String(importNo).padStart(4, "0")}`,
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(out.accepted, true, JSON.stringify(out.problems));
}
beforeEach(() => {
  importNo = 0;
});

describe("author ORCID and affiliation from a provider payload", () => {
  it("records each author's ORCID and the affiliation on the authorship, with ROR and country", async () => {
    await admit(
      openalex([
        work("W1", "10.1000/a", [
          authorship("Ada Lovelace", ADA, [MIT]),
          authorship("Grace Hopper", GRACE),
        ]),
      ]),
    );
    const { authors, authorships } = loadCatalogState(root).state;
    assert.deepEqual(
      authors.map((a) => [a.displayName, a.orcids.map((o) => o.value)]),
      [
        ["Ada Lovelace", [ADA]],
        ["Grace Hopper", [GRACE]],
      ],
    );
    assert.deepEqual(authorships[0]?.affiliations, [
      { text: "Massachusetts Institute of Technology", ror: "042nb2s44", country: "US" },
    ]);
    assert.equal(authorships[1]?.affiliations, undefined);
    assert.deepEqual(validateAuthorshipRecord(authorships[0]), []);
  });

  it("the same ORCID on two works is one person; the same name with another ORCID is another", async () => {
    await admit(openalex([work("W1", "10.1000/a", [authorship("Ada Lovelace", ADA)])]));
    await admit(
      openalex([
        work("W2", "10.1000/b", [
          authorship("A. Lovelace", ADA),
          authorship("Ada Lovelace", GRACE),
        ]),
      ]),
    );
    const { authors } = loadCatalogState(root).state;
    assert.equal(authors.length, 2, authors.map((a) => a.displayName).join(","));
    assert.deepEqual(authors.map((a) => a.orcids.map((o) => o.value)).sort(), [[GRACE], [ADA]]);
  });

  it("keeps a person's affiliation per work: a move is two affiliations, not one rewritten", async () => {
    const CERN = { display_name: "CERN", ror: "https://ror.org/01ggx4157", country_code: "CH" };
    await admit(openalex([work("W1", "10.1000/a", [authorship("Ada Lovelace", ADA, [MIT])])]));
    await admit(openalex([work("W2", "10.1000/b", [authorship("Ada Lovelace", ADA, [CERN])])]));
    const { authorships } = loadCatalogState(root).state;
    assert.deepEqual(authorships.map((a) => a.affiliations?.[0]?.country).sort(), ["CH", "US"]);
  });

  it("ignores an ORCID that is not valid instead of trusting it, and keeps the author", async () => {
    await admit(
      openalex([work("W1", "10.1000/a", [authorship("Ada Lovelace", "0000-0002-1825-0098")])]),
    );
    const { authors } = loadCatalogState(root).state;
    assert.equal(authors.length, 1);
    assert.deepEqual(authors[0]?.orcids, []);
  });

  it("reads Crossref's author ORCID and affiliation names the same way", async () => {
    const crossref = JSON.stringify({
      message: {
        items: [
          {
            DOI: "10.1000/c",
            title: ["Crossref work"],
            issued: { "date-parts": [[2021]] },
            author: [
              {
                given: "Ada",
                family: "Lovelace",
                ORCID: `http://orcid.org/${ADA}`,
                affiliation: [{ name: "Analytical Society" }],
              },
              { given: "No", family: "Orcid" },
            ],
          },
        ],
      },
    });
    await admit(crossref, "crossref");
    const { authors, authorships } = loadCatalogState(root).state;
    assert.deepEqual(
      authors.map((a) => a.orcids.length),
      [1, 0],
    );
    assert.deepEqual(authorships[0]?.affiliations, [{ text: "Analytical Society" }]);
  });

  it("a payload without these details admits exactly as before", async () => {
    await admit(
      openalex([work("W1", "10.1000/a", [{ author: { display_name: "Plain Author" } }])]),
    );
    const { authors, authorships } = loadCatalogState(root).state;
    assert.equal(authors.length, 1);
    assert.equal(authorships[0]?.affiliations, undefined);
  });
});

describe("validateAuthorshipRecord affiliations", () => {
  const base = {
    recordVersion: "library-record.v1",
    id: "H-0001",
    sourceVersionId: "V-0001",
    authorId: "P-0001",
    position: 1,
    role: "author",
    provenance: { importId: "I-0001", origin: "x" },
  };
  it("accepts text with optional ROR and country, refuses empty text, bad ROR or country", () => {
    assert.deepEqual(
      validateAuthorshipRecord({
        ...base,
        affiliations: [{ text: "MIT", ror: "042nb2s44", country: "US" }],
      }),
      [],
    );
    assert.ok(validateAuthorshipRecord({ ...base, affiliations: [{ text: "" }] }).length > 0);
    assert.ok(
      validateAuthorshipRecord({ ...base, affiliations: [{ text: "MIT", ror: "not a ror" }] })
        .length > 0,
    );
    assert.ok(
      validateAuthorshipRecord({ ...base, affiliations: [{ text: "MIT", country: "USA" }] })
        .length > 0,
    );
    assert.ok(validateAuthorshipRecord({ ...base, affiliations: "MIT" }).length > 0);
  });
});
