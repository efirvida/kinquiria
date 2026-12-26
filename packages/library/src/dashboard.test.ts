import assert from "node:assert/strict";
import { test } from "node:test";
import { bibliometrics } from "./bibliometrics.js";
import type { CatalogState } from "./catalog.js";
import {
  composeProjectCatalogs,
  dashboard,
  dashboardNetwork,
  dashboardWorks,
  mergeProjectCatalogs,
} from "./dashboard.js";

const base = {
  recordVersion: "library-record.v1" as const,
  provenance: { importId: "I-0001", origin: "test" },
};
const source = (id: string, collectionIds: string[] = [], workKind?: "article") => ({
  ...base,
  id,
  title: id,
  externalIds: [],
  keywordLabels: id === "S-0001" ? ["K-0001", "K-0002"] : [],
  collectionIds,
  ...(workKind === undefined ? {} : { workKind }),
});
const version = (id: string, sourceId: string, issued?: string, container?: string) => ({
  ...base,
  id,
  sourceId,
  versionKind: "publication" as const,
  relations: [],
  assetIds: [],
  ...(issued === undefined ? {} : { issued }),
  ...(container === undefined ? {} : { container }),
});
const descriptor = (
  id: string,
  sourceId: string,
  provider: string,
  asOf: string,
  citations?: number,
) => ({
  ...base,
  id,
  sourceId,
  provider,
  asOf,
  importId: "I-0001",
  fields: citations === undefined ? {} : { citations },
});
function fixture(): CatalogState {
  return {
    sources: [
      source("S-0001", ["C-0001"], "article"),
      source("S-0002", ["C-0001"]),
      source("S-0003"),
    ],
    versions: [
      version("V-0001", "S-0001", "2023", "Journal A"),
      version("V-0002", "S-0001", "2019-03-01", "Journal B"),
      version("V-0003", "S-0001", "n.d.", "Journal A"),
      version("V-0004", "S-0002", "undated"),
      version("V-0005", "S-0003", "2020", "Journal C"),
    ],
    authors: ["P-0001", "P-0002", "P-0003"].map((id) => ({
      ...base,
      id,
      displayName: "Same name",
      orcids: [],
      aliases: [],
    })),
    authorships: ["V-0001", "V-0002"].flatMap((sourceVersionId, i) => [
      {
        ...base,
        id: `H-000${i * 2 + 1}`,
        sourceVersionId,
        authorId: "P-0001",
        position: 1,
        role: "author" as const,
        affiliations: [{ text: "Institute" }, { text: "Again", ror: "042nb2s44", country: "US" }],
      },
      {
        ...base,
        id: `H-000${i * 2 + 2}`,
        sourceVersionId,
        authorId: "P-0002",
        position: 2,
        role: "author" as const,
      },
    ]),
    keywordLabels: [
      { ...base, id: "K-0001", label: "finite-element methods" },
      { ...base, id: "K-0002", label: "Finite Element Method" },
    ],
    affiliationDecisions: [
      {
        ...base,
        id: "AD-0001",
        proposalId: "AP-0001",
        text: "institute",
        ror: "042nb2s44",
        country: "US",
        approvedBy: "person",
        ts: "2026-01-01",
      },
    ],
    descriptors: [
      descriptor("D-0001", "S-0001", "openalex", "2025-01-01", 100),
      descriptor("D-0002", "S-0001", "openalex", "2026-01-01", 0),
      descriptor("D-0003", "S-0001", "crossref", "2026-01-01", 900),
      descriptor("D-0004", "S-0002", "openalex", "2025-06-01", 9),
      descriptor("D-0005", "S-0001", "openalex", "not a date", 999),
      descriptor("D-0006", "S-0001", "openalex", "2026-02-01"),
      descriptor("D-0007", "S-0001", "openalex", "2026-02-30", 999),
    ],
    edges: [
      ["V-0001", "S-0002"],
      ["V-0002", "S-0002"],
      ["V-0001", "S-0003"],
      ["V-0001", "S-9999"],
      ["V-0004", "S-9999"],
    ].map(([citingVersionId, citedSourceId], i) => ({
      ...base,
      id: `E-000${i + 1}`,
      citingVersionId: defined(citingVersionId),
      citedSourceId: defined(citedSourceId),
      relation: "cites" as const,
      mentionIds: [],
    })),
    assets: [],
    concepts: [],
    pending: [],
    mentions: [],
    imports: [],
    identityEvents: [],
  };
}
const options = { provider: "openalex" };

test("project catalog composition deduplicates DOI and exact OpenAlex identities transitively in input order", () => {
  const record = (id: string, externalIds: { scheme: "doi" | "openalex"; value: string }[]) => ({
    ...source(id),
    externalIds: externalIds.map((item) => ({ ...item, origin: "test" })),
  });
  const a = {
    libraryId: "first",
    state: {
      ...fixture(),
      sources: [record("A", [{ scheme: "doi", value: "https://doi.org/10.1234/AbC" }])],
    },
  };
  const b = {
    libraryId: "second",
    state: {
      ...fixture(),
      sources: [
        record("B", [
          { scheme: "doi", value: "doi:10.1234/abc" },
          { scheme: "openalex", value: "W123" },
        ]),
      ],
    },
  };
  const c = {
    libraryId: "third",
    state: { ...fixture(), sources: [record("C", [{ scheme: "openalex", value: "W123" }])] },
  };
  const before = structuredClone([a, b, c]);
  const result = composeProjectCatalogs([a, b, c]);
  assert.deepEqual(
    result.winners.map((item) => [item.libraryId, item.record.id]),
    [["first", "A"]],
  );
  assert.deepEqual(
    result.duplicates.map((item) => [
      item.winnerLibraryId,
      item.winnerSourceId,
      item.libraryId,
      item.sourceId,
    ]),
    [
      ["first", "A", "second", "B"],
      ["first", "A", "third", "C"],
    ],
  );
  assert.deepEqual([a, b, c], before);
});

test("project catalog composition uses DOI URL/prefix/case normalization and exact OpenAlex identifiers, never titles", () => {
  const record = (
    id: string,
    title: string,
    externalIds: { scheme: "doi" | "openalex"; value: string }[],
  ) => ({
    ...source(id),
    title,
    externalIds: externalIds.map((item) => ({ ...item, origin: "test" })),
  });
  const catalogs = [
    {
      libraryId: "one",
      state: {
        ...fixture(),
        sources: [
          record("A", "same", [{ scheme: "doi", value: "HTTP://DX.DOI.ORG/10.5555/XYZ" }]),
          record("B", "same", []),
        ],
      },
    },
    {
      libraryId: "two",
      state: {
        ...fixture(),
        sources: [
          record("C", "different", [{ scheme: "doi", value: "10.5555/xyz" }]),
          record("D", "same", []),
          record("E", "openalex", [{ scheme: "openalex", value: "https://openalex.org/W42" }]),
        ],
      },
    },
    {
      libraryId: "three",
      state: {
        ...fixture(),
        sources: [
          record("F", "openalex", [{ scheme: "openalex", value: "https://openalex.org/W42" }]),
        ],
      },
    },
  ];
  const result = composeProjectCatalogs(catalogs);
  assert.deepEqual(
    result.winners.map((item) => item.record.id),
    ["A", "B", "D", "E"],
  );
  assert.deepEqual(
    result.duplicates.map((item) => [item.sourceId, item.winnerSourceId]),
    [
      ["C", "A"],
      ["F", "E"],
    ],
  );
});

test("merged project catalog recomputes global dashboard from first-library winners and retains source attribution", () => {
  const first = fixture();
  const second = {
    ...fixture(),
    sources: [source("S-0001", [], "article"), source("S-0004", [], "article")],
    versions: [version("V-0001", "S-0001", "2024"), version("V-0004", "S-0004", "2025")],
  };
  const firstWithIdentity = {
    ...first,
    sources: [
      {
        ...defined(first.sources[0]),
        externalIds: [{ scheme: "doi" as const, value: "10.1234/same", origin: "first" }],
      },
      ...first.sources.slice(1),
    ],
  };
  const secondWithIdentity = {
    ...second,
    sources: [
      {
        ...defined(second.sources[0]),
        externalIds: [
          { scheme: "doi" as const, value: "https://doi.org/10.1234/SAME", origin: "second" },
        ],
      },
      defined(second.sources[1]),
    ],
  };
  const merged = mergeProjectCatalogs([
    { libraryId: "one", state: firstWithIdentity },
    { libraryId: "two", state: secondWithIdentity },
  ]);
  const result = dashboard(merged.state);
  assert.equal(
    result.selectedWorks,
    4,
    "three first-library works plus the unique second-library work",
  );
  assert.equal(
    result.byYear.rows.find((row) => row.key === "2024")?.count,
    undefined,
    "duplicate metadata comes from the first library, not the later version",
  );
  assert.deepEqual(
    merged.sources.find((row) => row.libraryId === "one" && row.sourceId === "S-0001"),
    {
      libraryId: "one",
      sourceId: "S-0001",
      mergedId: "one::S-0001",
    },
  );
  assert.deepEqual(merged.duplicates, [
    { libraryId: "two", sourceId: "S-0001", winnerLibraryId: "one", winnerSourceId: "S-0001" },
  ]);
});

test("dashboard decodes affiliation and country labels without changing identifiers, drill-down, counts or stored records", () => {
  const initial = fixture();
  const state: CatalogState = {
    ...initial,
    affiliationDecisions: (initial.affiliationDecisions ?? []).map((decision) => ({
      ...decision,
      name: "Approved Institute",
    })),
  };
  const before = structuredClone(state);
  const result = dashboard(state);
  assert.deepEqual(result.byInstitution.rows, [
    { key: "042nb2s44", label: "Approved Institute", count: 2 },
  ]);
  assert.deepEqual(result.byCountry.rows, [{ key: "US", label: "United States", count: 2 }]);
  assert.equal(result.byCountry.counted, 2);
  assert.equal(result.byInstitution.missing, 2);
  assert.equal(
    dashboardWorks(state, {
      dimension: "institution",
      key: defined(result.byInstitution.rows[0]).key,
    }).total,
    1,
  );
  assert.equal(
    dashboardWorks(state, { dimension: "country", key: defined(result.byCountry.rows[0]).key })
      .total,
    1,
  );
  assert.deepEqual(
    dashboardNetwork(state, { kind: "coauthorship", entity: "country" }).network.items,
    [{ id: "US", label: "United States", weight: 1 }],
  );
  const unknown: CatalogState = {
    ...state,
    affiliationDecisions: [],
    authorships: [
      {
        ...defined(state.authorships[0]),
        affiliations: [{ text: "042nb2s44", ror: "042nb2s44", country: "XX" }],
      },
    ],
  };
  assert.equal(
    defined(dashboard(unknown).byInstitution.rows[0]).label,
    "Institution name unavailable · ROR 042nb2s44",
  );
  assert.equal(
    defined(dashboard(unknown).byCountry.rows[0]).label,
    "Country name unavailable · XX",
  );
  assert.deepEqual(state, before);
  assert.equal(
    defined(bibliometrics(state).byCountry.rows[0]).label,
    undefined,
    "existing CLI/domain tables remain unchanged",
  );
});

test("dashboard counts distinct works, earliest parsable years, unknown kinds and overlapping declared venues", () => {
  const state = fixture(),
    before = structuredClone(state);
  const result = dashboard(state, options);
  assert.equal(result.selectedWorks, 3);
  assert.deepEqual(result.period, { from: 2019, to: 2020 });
  assert.equal(result.representedAuthors, 2);
  assert.equal(result.authorships, 4);
  assert.deepEqual(result.byYear.rows, [
    { key: "2019", count: 1 },
    { key: "2020", count: 1 },
  ]);
  assert.equal(result.byYear.missing, 1);
  assert.deepEqual(result.byKind.rows, [
    { key: "unknown", count: 2 },
    { key: "article", count: 1 },
  ]);
  assert.equal(result.byKind.missing, 2);
  assert.deepEqual(
    result.byVenue.rows,
    ["Journal A", "Journal B", "Journal C"].map((key) => ({ key, count: 1 })),
  );
  assert.equal(result.byVenue.counted, 2);
  assert.equal(result.byVenue.missing, 1);
  assert.match(result.byVenue.note, /once per unique container per source.*overlap/i);
  assert.deepEqual(result.byAuthor.rows, bibliometrics(state, { top: 100 }).byAuthor.rows);
  assert.deepEqual(result.byInstitution.rows, [{ key: "042nb2s44", label: "Again", count: 2 }]);
  assert.equal(result.byInstitution.missing, 2);
  assert.deepEqual(result.byCountry.rows, [{ key: "US", label: "United States", count: 2 }]);
  assert.deepEqual(result.byKeyword.rows, [
    { key: "finite element method", label: "Finite Element Method", count: 1 },
  ]);
  assert.deepEqual(result.choices, {
    collections: ["C-0001"],
    years: [2019, 2020],
    workKinds: ["article", "unknown"],
    providers: ["crossref", "openalex"],
  });
  assert.deepEqual(state, before);
});

test("all panels filter the source selection, preserving undated works only without year bounds", () => {
  const state = fixture();
  const result = dashboard(state, {
    ...options,
    collectionId: "C-0001",
    yearFrom: 2019,
    yearTo: 2019,
    workKind: "article",
  });
  assert.equal(result.selectedWorks, 1);
  assert.equal(result.authorships, 4);
  assert.equal(result.undatedExcluded, 0);
  assert.equal(result.byVenue.rows.length, 2);
  assert.equal(result.citations.counted, 1);
  assert.equal(
    defined(result.coverage.find((r: { key: string }) => r.key === "references")).counted,
    1,
  );
  assert.equal(dashboard(state, { collectionId: "C-0001", yearFrom: 2019 }).undatedExcluded, 1);
  assert.equal(dashboard(state, { workKind: "unknown" }).selectedWorks, 2);
  assert.equal(dashboard(state, { collectionId: "not-present" }).selectedWorks, 0);
  assert.equal(dashboard(state, { yearTo: 2018 }).selectedWorks, 0);
});

test("snapshots select the latest valid citation assertion per source/provider, never add providers or treat absence as zero", () => {
  const result = dashboard(fixture(), options).citations;
  assert.equal(result.provider, "openalex");
  assert.equal(result.counted, 2);
  assert.equal(result.missing, 1);
  assert.deepEqual(result.dateRange, { from: "2025-06-01", to: "2026-01-01" });
  assert.deepEqual(result.rows, [
    { sourceId: "S-0002", title: "S-0002", count: 9, asOf: "2025-06-01", descriptorId: "D-0004" },
    {
      sourceId: "S-0001",
      title: "S-0001",
      year: 2019,
      count: 0,
      asOf: "2026-01-01",
      descriptorId: "D-0002",
    },
  ]);
  assert.deepEqual(
    result.distribution.map((r: { count: number }) => r.count),
    [1, 1, 0, 0, 0],
  );
  assert.equal(
    defined(dashboard(fixture(), { provider: "crossref" }).citations.rows[0]).count,
    900,
  );
});

test("bounded paginated work data supports selection export and exact ranking drill-down", () => {
  const state = fixture();
  const page = dashboardWorks(state, { ...options, limit: 1 });
  assert.equal(page.total, 3);
  assert.equal(page.nextOffset, 1);
  assert.equal(defined(page.rows[0]).sourceId, "S-0001");
  assert.equal(defined(page.rows[0]).year, 2019);
  assert.equal(defined(page.rows[0]).references, 3);
  assert.equal(defined(defined(page.rows[0]).citation).count, 0);
  for (const [dimension, key] of [
    ["venue", "Journal B"],
    ["author", "P-0001"],
    ["institution", "042nb2s44"],
    ["country", "US"],
    ["keyword", "finite element method"],
    ["kind", "article"],
  ] as const) {
    const drilled = dashboardWorks(state, { ...options, dimension, key });
    assert.equal(drilled.total, 1, dimension);
    assert.equal(defined(drilled.rows[0]).sourceId, "S-0001", dimension);
    assert.equal(drilled.nextOffset, null);
  }
  assert.deepEqual(dashboardWorks(state, { offset: 3 }).rows, []);
});

test("network delegation retains external reference outdegree, co-citation denominators and shared external references", () => {
  const state = fixture(),
    before = structuredClone(state);
  const selection = {
    collectionId: "C-0001",
    counting: "fractional",
    kind: "citation",
    displayLimit: 1,
  } as const;
  const result = dashboardNetwork(state, selection);
  assert.deepEqual(result.network.links, [{ source: "S-0001", target: "S-0002", weight: 1 / 3 }]);
  assert.equal(result.network.coverage.denominator, 2);
  assert.equal(result.visualization.items.length, 1);
  assert.equal(result.visualization.omittedItems, 1);
  assert.equal(result.visualization.omittedLinks, 1);
  assert.equal(
    defined(
      dashboardNetwork(state, { ...selection, kind: "bibliographic-coupling" }).network.links[0],
    ).weight,
    1,
  );
  assert.deepEqual(dashboardNetwork(state, { ...selection, kind: "cocitation" }).network.links, []);
  const co = dashboardNetwork(state, {
    ...selection,
    collectionId: undefined,
    kind: "cocitation",
  }).network;
  assert.ok(
    co.links.some(
      (l: { source: string; target: string; weight: number }) =>
        l.source === "S-0002" && l.target === "S-0003" && l.weight === 0.5,
    ),
  );
  for (const kind of [
    "coauthorship",
    "keyword-cooccurrence",
    "citation",
    "cocitation",
    "bibliographic-coupling",
  ] as const) {
    const graph = dashboardNetwork(state, { kind, minOccurrences: 999 }).network;
    assert.deepEqual(graph.items, []);
    assert.ok(graph.coverage.droppedItems > 0);
  }
  assert.deepEqual(state, before);
});

test("empty catalog and missing fields return honest zero denominators without fabricated providers", () => {
  const state = fixture();
  const empty = { ...state, sources: [] };
  const result = dashboard(empty);
  assert.equal(result.selectedWorks, 0);
  assert.equal(result.period, null);
  assert.equal(result.citations.provider, null);
  assert.deepEqual(result.citations.rows, []);
  assert.ok(
    result.coverage.every(
      (r: { counted: number; missing: number }) => r.counted === 0 && r.missing === 0,
    ),
  );
  assert.deepEqual(dashboardWorks(empty).rows, []);
  assert.equal(dashboardNetwork(empty, { kind: "citation" }).network.coverage.denominator, 0);
});

test("citation bands include both boundaries, invalid counts stay missing, top rankings never truncate coverage or export", () => {
  const state = fixture();
  const counts = [0, 1, 9, 10, 49, 50, 99, 100, 101, -1, 1.5, NaN, Infinity];
  const sources = Array.from({ length: 110 }, (_, i) =>
    source(`S-${String(i + 1).padStart(4, "0")}`),
  );
  const selected = {
    ...state,
    sources,
    descriptors: sources.map((s, i) =>
      descriptor(
        `D-${String(i + 1).padStart(4, "0")}`,
        s.id,
        "openalex",
        "2026-01-01",
        counts[i] ?? 1,
      ),
    ),
  };
  const result = dashboard(selected, options);
  assert.equal(result.citations.counted, 106);
  assert.equal(result.citations.missing, 4);
  assert.equal(result.citations.rows.length, 100);
  assert.equal(result.citations.truncated, true);
  assert.deepEqual(
    result.citations.distribution.map((row) => row.count),
    [1, 99, 2, 2, 2],
  );
  const page = dashboardWorks(selected, { ...options, offset: 100, limit: 500 });
  assert.equal(page.total, 110);
  assert.equal(page.rows.length, 10);
  assert.equal(page.nextOffset, null);
  assert.deepEqual(
    result,
    dashboard(
      {
        ...selected,
        sources: [...sources].reverse(),
        descriptors: [...selected.descriptors].reverse(),
      },
      options,
    ),
  );
});

test("valid ISO timestamps with timezone offsets compete by instant, not lexical text or provider maximum", () => {
  const state = fixture();
  const result = dashboard(
    {
      ...state,
      descriptors: [
        descriptor("D-0100", "S-0001", "openalex", "2026-01-01T01:00:00+02:00", 10),
        descriptor("D-0101", "S-0001", "openalex", "2026-01-01T00:00:00Z", 2),
        descriptor("D-0102", "S-0002", "openalex", "2026-01-01T02:00:00+02:00", 3),
      ],
    },
    options,
  ).citations;
  assert.deepEqual(
    result.rows.map((row) => [row.sourceId, row.count, row.asOf]),
    [
      ["S-0002", 3, "2026-01-01T02:00:00+02:00"],
      ["S-0001", 2, "2026-01-01T00:00:00Z"],
    ],
  );
  assert.equal(result.counted, 2);
  assert.equal(result.missing, 1);
});

test("all network entities delegate their existing meaning and filtered dependents cannot leak people or keywords", () => {
  const state = fixture();
  for (const entity of ["author", "organisation", "country"] as const) {
    const result = dashboardNetwork(state, { kind: "coauthorship", entity, workKind: "unknown" });
    assert.deepEqual(result.network.items, []);
    assert.equal(result.network.coverage.missing, 2);
  }
  const organisations = dashboardNetwork(state, {
    kind: "coauthorship",
    entity: "organisation",
  }).network;
  assert.deepEqual(
    organisations.items.map((item) => item.id),
    ["042nb2s44"],
  );
  assert.equal(organisations.coverage.counted, 1);
  assert.equal(organisations.coverage.missing, 2);
  assert.deepEqual(
    dashboardNetwork(state, { kind: "keyword-cooccurrence", workKind: "unknown" }).network.items,
    [],
  );
  const selected = dashboard(state, { workKind: "unknown" });
  assert.deepEqual(selected.byAuthor.rows, []);
  assert.deepEqual(selected.byInstitution.rows, []);
  assert.deepEqual(selected.byKeyword.rows, []);
  assert.equal(selected.citations.missing, 2); // Default provider is crossref, with no assertion for these sources.
});

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}
