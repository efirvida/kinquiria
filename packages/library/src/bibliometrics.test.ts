import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bibliometrics,
  buildKeywordCooccurrence,
  type CatalogState,
  withManualKeywords,
} from "./index.js";
import type {
  Affiliation,
  AuthorRecord,
  AuthorshipRecord,
  SourceRecord,
  SourceVersionRecord,
} from "./records.js";

const base = {
  recordVersion: "library-record.v1" as const,
  provenance: { importId: "I-0001", origin: "fixture" },
};
const source = (id: string, keywordLabels: string[] = []): SourceRecord => ({
  ...base,
  id,
  title: id,
  externalIds: [],
  keywordLabels,
  collectionIds: [],
});
const version = (id: string, sourceId: string, issued?: string): SourceVersionRecord => ({
  ...base,
  id,
  sourceId,
  versionKind: "publication",
  relations: [],
  assetIds: [],
  ...(issued === undefined ? {} : { issued }),
});
const author = (id: string, orcid = false): AuthorRecord => ({
  ...base,
  id,
  displayName: "Same name",
  aliases: [],
  orcids: orcid ? [{ scheme: "orcid", value: "0000-0002-1825-0097", origin: "fixture" }] : [],
});
const authorship = (
  id: string,
  sourceVersionId: string,
  authorId: string,
  affiliations?: Affiliation[],
): AuthorshipRecord => ({
  ...base,
  id,
  sourceVersionId,
  authorId,
  position: 1,
  role: "author",
  ...(affiliations === undefined ? {} : { affiliations }),
});
function empty(): CatalogState {
  return {
    sources: [],
    versions: [],
    authors: [],
    authorships: [],
    keywordLabels: [],
    assets: [],
    concepts: [],
    pending: [],
    edges: [],
    mentions: [],
    imports: [],
    identityEvents: [],
  };
}
function fixture(): CatalogState {
  return {
    ...empty(),
    sources: [
      source("S-1", ["K-1", "K-2", "K-3"]),
      source("S-2", ["K-2"]),
      source("S-3"),
      source("S-4"),
    ],
    versions: [
      version("V-2", "S-1", "2023"),
      version("V-1", "S-1", "2019-02-03"),
      version("V-3", "S-2", "2020"),
      version("V-4", "S-3", "undated"),
    ],
    authors: [author("P-1", true), author("P-2"), author("P-3"), author("P-unused")],
    authorships: [
      authorship("H-1", "V-1", "P-1", [{ text: "MIT", ror: "042nb2s44", country: "US" }]),
      authorship("H-2", "V-1", "P-2"),
      authorship("H-3", "V-2", "P-1", [{ text: "MIT renamed", ror: "042nb2s44", country: "US" }]),
      authorship("H-4", "V-2", "P-2", []),
      authorship("H-5", "V-3", "P-1", [{ text: "CERN", country: "CH" }]),
      authorship("H-6", "V-3", "P-2", [{ text: "Independent" }]),
      authorship("H-7", "V-4", "P-3"),
    ],
    keywordLabels: [
      { ...base, id: "K-1", label: "finite-element methods" },
      { ...base, id: "K-2", label: "Finite Element Method" },
      { ...base, id: "K-3", label: "FEM" },
    ],
  };
}
const tableNames = ["byYear", "byAuthor", "byKeyword", "byInstitution", "byCountry"] as const;

describe("bibliometrics", () => {
  it("reports source years from the earliest issued version, with missing years", () => {
    const result = bibliometrics(fixture());
    assert.deepEqual(result.byYear.rows, [
      { key: "2019", count: 1 },
      { key: "2020", count: 1 },
    ]);
    assert.equal(result.byYear.counted, 2);
    assert.equal(result.byYear.missing, 2);
    assert.match(result.byYear.note, /no parsable year/);
  });

  it("counts manual keywords: a new one once, an attached one on top of the declared, never twice for one source", () => {
    const state = withManualKeywords(fixture(), [
      { label: "Brand new", sourceIds: ["S-3"] },
      { label: "fem", sourceIds: ["S-2", "S-1"] },
      { label: "Finite element method", sourceIds: ["S-2", "S-2"] },
    ]);
    const { byKeyword } = bibliometrics(state);
    const count = (key: string) => byKeyword.rows.find((row) => row.key === key)?.count;
    assert.equal(count("brand new"), 1);
    assert.equal(count("fem"), 2); // S-1 declares it and attaches it (once), S-2 attaches it
    assert.equal(count("finite element method"), 2); // S-2 declares it and attaches it (once)
    assert.equal(byKeyword.counted, 3); // S-1, S-2, S-3
    assert.equal(byKeyword.missing, 1);
  });

  it("leaves the state alone when nothing is written, and ignores sources it does not hold", () => {
    const state = fixture();
    assert.equal(withManualKeywords(state, []), state);
    const folded = withManualKeywords(state, [{ label: "ghost", sourceIds: ["S-404"] }]);
    assert.deepEqual(bibliometrics(folded).byKeyword, bibliometrics(state).byKeyword);
  });

  it("puts manual keywords in the keyword co-occurrence network", () => {
    const state = withManualKeywords(fixture(), [{ label: "Brand new", sourceIds: ["S-2"] }]);
    const network = buildKeywordCooccurrence(state, { expansion: "normal-form" });
    const labels = network.items.map((item) => item.label);
    assert.ok(labels.includes("Brand new"), JSON.stringify(labels));
    assert.ok(
      network.links.some((link) => link.weight >= 1),
      "S-2 now pairs finite element method with brand new",
    );
  });

  it("counts authorships without merging same-name people and reports authors without ORCID", () => {
    const { byAuthor } = bibliometrics(fixture());
    assert.deepEqual(byAuthor.rows, [
      { key: "P-1", label: "Same name", count: 3 },
      { key: "P-2", label: "Same name", count: 3 },
      { key: "P-3", label: "Same name", count: 1 },
    ]);
    assert.equal(byAuthor.counted, 7);
    assert.equal(byAuthor.missing, 0);
    assert.match(byAuthor.note, /2 .*authors.*no ORCID/);
  });

  it("groups normal forms once per source but never expands FEM", () => {
    const { byKeyword } = bibliometrics(fixture());
    assert.deepEqual(byKeyword.rows, [
      { key: "finite element method", label: "Finite Element Method", count: 2 },
      { key: "fem", label: "FEM", count: 1 },
    ]);
    assert.equal(byKeyword.counted, 2);
    assert.equal(byKeyword.missing, 2);
    assert.match(byKeyword.note, /no keywords/);
  });

  it("counts affiliations on each authorship, including a move, with separate coverage", () => {
    const result = bibliometrics(fixture());
    assert.deepEqual(result.byInstitution.rows, [
      { key: "042nb2s44", count: 2 },
      { key: "CERN", count: 1 },
      { key: "Independent", count: 1 },
    ]);
    assert.equal(result.byInstitution.counted, 4);
    assert.equal(result.byInstitution.missing, 3);
    assert.match(result.byInstitution.note, /no affiliation/);
    assert.deepEqual(result.byCountry.rows, [
      { key: "US", count: 2 },
      { key: "CH", count: 1 },
    ]);
    assert.equal(result.byCountry.counted, 3);
    assert.equal(result.byCountry.missing, 4);
    assert.match(result.byCountry.note, /no country/);
    for (const name of tableNames) {
      assert.equal(
        result[name].counted + result[name].missing,
        name === "byYear" || name === "byKeyword" ? 4 : 7,
      );
    }
  });

  it("counts each coauthor pair once per source across versions", () => {
    assert.deepEqual(bibliometrics(fixture()).coauthorship, {
      edges: [{ a: "P-1", b: "P-2", weight: 2 }],
      authors: 3,
      sourcesWithOneAuthor: 1,
    });
  });

  it("deduplicates institution and country keys within a multi-affiliated authorship", () => {
    const state = fixture();
    const result = bibliometrics({
      ...state,
      authorships: [
        authorship("H-1", "V-1", "P-1", [
          { text: "MIT", ror: "042nb2s44", country: "US" },
          { text: "MIT again", ror: "042nb2s44", country: "US" },
          { text: "Other", country: "CH" },
        ]),
      ],
    });
    assert.deepEqual(result.byInstitution.rows, [
      { key: "042nb2s44", count: 1 },
      { key: "Other", count: 1 },
    ]);
    assert.deepEqual(result.byCountry.rows, [
      { key: "CH", count: 1 },
      { key: "US", count: 1 },
    ]);
    assert.equal(result.byInstitution.counted, 1);
    assert.equal(result.byCountry.counted, 1);
  });

  it("limits every table and edges, defaults to 20 and caps at 100 without truncating denominators", () => {
    const ids = Array.from({ length: 110 }, (_, i) => String(i).padStart(3, "0"));
    const state: CatalogState = {
      ...empty(),
      sources: ids.map((id) => source(`S-${id}`, [`K-${id}`])),
      versions: ids.map((id, i) => version(`V-${id}`, `S-${id}`, String(1900 + i))),
      keywordLabels: ids.map((id) => ({ ...base, id: `K-${id}`, label: `keyword ${id}` })),
      authors: [author("P-hub"), ...ids.map((id) => author(`P-${id}`))],
      authorships: ids.flatMap((id) => [
        authorship(`H-${id}`, `V-${id}`, `P-${id}`, [{ text: `Institution ${id}`, country: id }]),
        authorship(`H-hub-${id}`, `V-${id}`, "P-hub"),
      ]),
    };
    for (const [options, expected] of [
      [undefined, 20],
      [{ top: 1 }, 1],
      [{ top: 100 }, 100],
      [{ top: 1000 }, 100],
      [{ top: 0 }, 0],
    ] as const) {
      const result = bibliometrics(state, options);
      for (const name of tableNames) assert.equal(result[name].rows.length, expected);
      assert.equal(result.coauthorship.edges.length, expected);
      assert.equal(result.byAuthor.counted, 220);
      assert.equal(result.byYear.counted, 110);
      assert.equal(result.byInstitution.counted + result.byInstitution.missing, 220);
      if (expected > 0)
        assert.deepEqual(result.coauthorship.edges[0], { a: "P-000", b: "P-hub", weight: 1 });
    }
  });

  it("returns empty tables with denominators for an empty library", () => {
    const result = bibliometrics(empty());
    for (const name of tableNames) {
      assert.deepEqual(result[name].rows, []);
      assert.equal(result[name].counted, 0);
      assert.equal(result[name].missing, 0);
      assert.ok(result[name].note.length > 0);
    }
    assert.deepEqual(result.coauthorship, { edges: [], authors: 0, sourcesWithOneAuthor: 0 });
  });

  it("is deterministic under shuffled arrays and does not mutate its input", () => {
    const state = fixture();
    const before = structuredClone(state);
    const shuffled = {
      ...state,
      sources: [...state.sources].reverse(),
      versions: [...state.versions].reverse(),
      authors: [...state.authors].reverse(),
      authorships: [...state.authorships].reverse(),
      keywordLabels: [...state.keywordLabels].reverse(),
    };
    assert.deepEqual(bibliometrics(state), bibliometrics(shuffled));
    assert.deepEqual(state, before);
    assert.deepEqual(bibliometrics(state), bibliometrics(state));
  });
});
