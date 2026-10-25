import assert from "node:assert/strict";
import { test } from "node:test";
import type { CatalogState } from "./catalog.js";
import {
  buildBibliographicCoupling,
  buildCitation,
  buildCoauthorship,
  buildCocitation,
  buildKeywordCooccurrence,
} from "./networks.js";

const base = {
  recordVersion: "library-record.v1" as const,
  provenance: { importId: "I-0001", origin: "fixture" },
};
export function networkFixture(): CatalogState {
  return {
    sources: [1, 2, 3, 4].map((n) => ({
      ...base,
      id: `S-${n}`,
      title: `Paper ${n}`,
      externalIds: [],
      keywordLabels: n === 1 ? ["K-1", "K-2", "K-3"] : [],
      collectionIds: n < 3 ? ["C-1"] : [],
    })),
    versions: [1, 2, 3, 4].map((n) => ({
      ...base,
      id: `V-${n}`,
      sourceId: `S-${n}`,
      versionKind: "publication",
      container: `Journal ${n}`,
      relations: [],
      assetIds: [],
    })),
    authors: [1, 2, 3].map((n) => ({
      ...base,
      id: `P-${n}`,
      displayName: `Person ${n}`,
      orcids: [],
      aliases: [],
    })),
    authorships: [1, 2, 3].map((n) => ({
      ...base,
      id: `H-${n}`,
      sourceVersionId: "V-1",
      authorId: `P-${n}`,
      role: "author",
      position: n,
      affiliations: [
        { text: `Org ${n}`, ror: `ror-${n}`, country: ["US", "GB", "FR"][n - 1] as string },
      ],
    })),
    keywordLabels: ["Mesh", "mesh", "FEM"].map((label, i) => ({
      ...base,
      id: `K-${i + 1}`,
      label,
    })),
    concepts: [
      {
        ...base,
        id: "C-mesh",
        preferredLabel: "Mesh concept",
        equivalences: ["K-1", "K-2"].map((labelId) => ({
          labelId,
          kind: "explicit",
          approvedBy: "person",
        })),
      },
    ],
    edges: [
      [1, 3],
      [1, 4],
      [2, 3],
      [2, 4],
    ].map(([a, b], i) => ({
      ...base,
      id: `E-${i}`,
      citingVersionId: `V-${a}`,
      citedSourceId: `S-${b}`,
      relation: "cites",
      mentionIds: [],
    })),
    assets: [],
    pending: [],
    mentions: [],
    imports: [],
    identityEvents: [],
  };
}
const weights = (view: ReturnType<typeof buildCoauthorship>) =>
  view.links.map((l) => [l.source, l.target, l.weight]);
test("coauthorship full/fractional counts deduplicate versions, exclude editors, reconcile coverage and threshold drops", () => {
  const state = networkFixture();
  const copy = structuredClone(state);
  for (const entity of ["author", "organisation", "country"] as const) {
    const full = buildCoauthorship(state, { entity });
    assert.deepEqual(
      full.links.map((l) => l.weight),
      [1, 1, 1],
    );
    assert.deepEqual(
      buildCoauthorship(state, { entity, counting: "fractional" }).links.map((l) => l.weight),
      [0.5, 0.5, 0.5],
    );
    assert.equal(full.coverage.denominator, 4);
    assert.equal(full.coverage.counted, 1);
    assert.equal(full.coverage.missing, 3);
  }
  const dropped = buildCoauthorship(state, { minOccurrences: 2 });
  assert.equal(dropped.items.length, 0);
  assert.equal(dropped.coverage.droppedItems, 3);
  assert.equal(dropped.coverage.droppedLinks, 3);
  assert.equal(buildCoauthorship(state, { minLinkStrength: 2 }).coverage.droppedLinks, 3);
  assert.equal(buildCoauthorship(state, { collectionId: "C-1" }).coverage.denominator, 2);
  assert.deepEqual(state, copy);
  const first = state.authorships[0];
  assert.ok(first);
  const repeated = {
    ...state,
    authorships: [
      ...state.authorships,
      { ...first, id: "H-repeat" },
      { ...first, id: "H-editor", authorId: "editor", role: "editor" as const },
    ],
  };
  assert.deepEqual(weights(buildCoauthorship(repeated)), weights(buildCoauthorship(state)));
});
test("keyword expansion is declared and only concepts in force bind labels", () => {
  const state = networkFixture();
  assert.equal(buildKeywordCooccurrence(state).expansion, "none");
  assert.equal(buildKeywordCooccurrence(state).links.length, 3);
  assert.equal(buildKeywordCooccurrence(state, { expansion: "normal-form" }).links.length, 1);
  const concepts = buildKeywordCooccurrence(state, { expansion: "concepts" });
  assert.deepEqual(
    concepts.items.map((i) => i.id),
    ["C-mesh", "K-3"],
  );
  assert.equal(concepts.links.length, 1);
  assert.equal(concepts.coverage.missing, 3);
  const proposed = {
    ...state,
    equivalenceProposals: [
      {
        ...base,
        id: "Q-1",
        preferredLabel: "Mesh is FEM",
        labelIds: ["K-1", "K-3"],
        origin: { kind: "agent" as const },
        proposedBy: "agent",
        ts: "2026-01-01T00:00:00Z",
      },
    ],
  };
  assert.deepEqual(buildKeywordCooccurrence(proposed, { expansion: "concepts" }), concepts);
  assert.deepEqual(
    buildKeywordCooccurrence(state, { counting: "fractional" }).links.map((l) => l.weight),
    [0.5, 0.5, 0.5],
  );
});
test("citation kinds use stored edges, missing references remain missing, and every link has hand-computed strength", () => {
  const state = networkFixture();
  assert.deepEqual(weights(buildCitation(state)), [
    ["S-1", "S-3", 1],
    ["S-1", "S-4", 1],
    ["S-2", "S-3", 1],
    ["S-2", "S-4", 1],
  ]);
  assert.deepEqual(
    buildCitation(state, { counting: "fractional" }).links.map((l) => l.weight),
    [0.5, 0.5, 0.5, 0.5],
  );
  for (const builder of [buildCocitation, buildBibliographicCoupling]) {
    const view = builder(state);
    assert.equal(view.coverage.sourcesWithoutReferences, 2);
    assert.equal(view.coverage.missing, 2);
    assert.equal(view.coverage.counted, 2);
    assert.equal(view.links.length, 1);
    assert.equal(view.links[0]?.weight, 2);
    assert.equal(builder(state, { counting: "fractional" }).links[0]?.weight, 2);
    assert.equal(builder({ ...state, edges: [] }).coverage.missing, 4);
    assert.equal(builder(state, { entity: "source" }).links[0]?.weight, 2);
    assert.equal(builder(state, { entity: "author" }).links.length, 0);
  }
  assert.deepEqual(weights(buildCocitation(state)), [["S-3", "S-4", 2]]);
  assert.deepEqual(weights(buildBibliographicCoupling(state)), [["S-1", "S-2", 2]]);
  const first = state.edges[0];
  assert.ok(first);
  const duplicate = { ...state, edges: [...state.edges, { ...first, id: "E-repeat" }] };
  assert.deepEqual(weights(buildCocitation(duplicate)), weights(buildCocitation(state)));
});
test("three-way reference fractional shares and author/journal projections have exact weights", () => {
  const original = networkFixture();
  const state = {
    ...original,
    edges: [
      [1, 2],
      [1, 3],
      [1, 4],
      [2, 3],
      [2, 4],
      [3, 4],
    ].map(([a, b], i) => ({
      ...base,
      id: `E-${i}`,
      citingVersionId: `V-${a}`,
      citedSourceId: `S-${b}`,
      relation: "cites" as const,
      mentionIds: [],
    })),
    authorships: [1, 2, 3, 4].map((n) => ({
      ...base,
      id: `H-${n}`,
      authorId: `P-${n}`,
      sourceVersionId: `V-${n}`,
      role: "author" as const,
      position: 1,
    })),
  };
  assert.deepEqual(weights(buildCocitation(state, { counting: "fractional" })), [
    ["S-2", "S-3", 0.5],
    ["S-2", "S-4", 0.5],
    ["S-3", "S-4", 1.5],
  ]);
  assert.deepEqual(weights(buildBibliographicCoupling(state, { counting: "fractional" })), [
    ["S-1", "S-2", 1.5],
    ["S-1", "S-3", 0.5],
    ["S-2", "S-3", 0.5],
  ]);
  for (const builder of [buildCitation, buildCocitation, buildBibliographicCoupling]) {
    for (const counting of ["full", "fractional"] as const) {
      const expected = builder(state, { counting }).links.map((l) => l.weight);
      for (const entity of ["author", "source"] as const) {
        assert.deepEqual(
          builder(state, { counting, entity }).links.map((l) => l.weight),
          expected,
        );
      }
    }
  }
});

test("unresolved affiliations and incomplete provider assertions remain visible", () => {
  const original = networkFixture();
  const state: CatalogState = {
    ...original,
    authorships: original.authorships.map((a) => ({
      ...a,
      affiliations: [{ text: "Unknown" }],
    })),
    imports: [
      {
        ...base,
        id: "I-0001",
        format: "provider-json",
        adapterVersion: "fixture",
        inputName: "fixture",
        payloadHash: `sha256:${"a".repeat(64)}`,
        entries: 4,
        provider: "fixture-provider",
        coverage: { returned: 2 },
      },
    ],
  };
  const unresolved = buildCoauthorship(state, { entity: "organisation" });
  assert.equal(unresolved.coverage.unresolvedAffiliations, 3);
  assert.equal(unresolved.coverage.counted, 0);
  assert.equal(unresolved.coverage.missing, 4);
  assert.deepEqual(unresolved.coverage.incompleteProviders, ["fixture-provider"]);
  const decided: CatalogState = {
    ...state,
    affiliationDecisions: [
      {
        ...base,
        id: "F-1",
        proposalId: "Q-1",
        text: "Unknown",
        ror: "042nb2s44",
        country: "US",
        approvedBy: "person",
        ts: "2026-01-01T00:00:00Z",
      },
    ],
  };
  assert.equal(buildCoauthorship(decided, { entity: "organisation" }).coverage.counted, 1);
  assert.equal(buildCoauthorship(decided, { entity: "country" }).coverage.counted, 1);
});

test("invalid thresholds and choices reject without changing the catalog", () => {
  const state = networkFixture();
  const before = structuredClone(state);
  for (const minOccurrences of [-1, Number.NaN, Infinity])
    assert.throws(() => buildCoauthorship(state, { minOccurrences }), /finite non-negative/);
  assert.throws(() => buildCoauthorship(state, { counting: "other" as never }), /counting/);
  assert.deepEqual(state, before);
});
