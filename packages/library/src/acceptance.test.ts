/**
 * The prospective acceptance matrix of ARCHITECTURE.md §22.2.3, executed.
 *
 * Each case observes state before and after through the public interface:
 * canonical counts are separated from imports, pending records and mentions, and
 * provenance is read by query. These are fixtures, not a population study: they
 * say the rules behave as declared, not that matching is accurate in general.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FRAGMENT_SPEC } from "@kinquiria/core";
import { ingestExtractedReferences, ingestProviderJson } from "./adapters.js";
import { type AdmissionOutcome, admitImport, admitReferences } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { LibraryCatalog, loadLibraryState } from "./catalog.js";
import { LIBRARY_RECORD_VERSION, type SourceRecord } from "./records.js";

const ACTOR = { id: "agent-1" };
const TS = "2026-10-17T12:00:00.000Z";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gentle-acceptance-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

interface Counts {
  readonly sources: number;
  readonly versions: number;
  readonly authorships: number;
  readonly edges: number;
  readonly mentions: number;
  readonly pending: number;
  readonly imports: number;
}

function counts(): Counts {
  const state = LibraryCatalog.open(root).state;
  return {
    sources: state.sources.length,
    versions: state.versions.length,
    authorships: state.authorships.length,
    edges: state.edges.length,
    mentions: state.mentions.length,
    pending: state.pending.length,
    imports: state.imports.length,
  };
}

function bibtexEntry(options: {
  readonly key: string;
  readonly doi?: string;
  readonly title?: string;
  readonly authors?: readonly string[];
  readonly year?: string;
}): string {
  const fields = [
    `title = {${options.title ?? "A Hybrid Finite Element Formulation"}}`,
    options.doi === undefined ? undefined : `doi = {${options.doi}}`,
    options.authors === undefined ? undefined : `author = {${options.authors.join(" and ")}}`,
    `year = ${options.year ?? "2015"}`,
  ].filter((field): field is string => field !== undefined);
  return `@article{${options.key},\n  ${fields.join(",\n  ")}\n}\n`;
}

async function admitText(
  importId: string,
  text: string,
  extra: { readonly provider?: string; readonly coverage?: { returned: number } } = {},
): Promise<AdmissionOutcome> {
  const ingested = ingestBibtex(text);
  return admitImport({
    root,
    importId,
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: ACTOR,
    ts: TS,
    ...extra,
  });
}

const LOCATOR = {
  assetId: `sha256:${"e".repeat(64)}`,
  selectors: [
    {
      type: "FragmentSelector" as const,
      conformsTo: FRAGMENT_SPEC.pdf,
      value: "page=7&viewrect=2,3,4,5",
    },
  ],
};

describe("case 1: two bibliographies, one work, distinct citekeys", () => {
  it("keeps one source, one authorship set, two import-scoped aliases and the provenance", async () => {
    const firstText = bibtexEntry({
      key: "alice24",
      doi: "10.1000/abc",
      authors: ["Jeon, H. M.", "Lee, Y."],
    });
    const first = await admitText("I-0001", firstText);
    assert.equal(first.accepted, true, JSON.stringify(first.problems));
    const before = counts();

    const original = LibraryCatalog.open(root).state;
    const secondText = bibtexEntry({
      key: "survey7",
      doi: "https://doi.org/10.1000/ABC",
      title: "a hybrid finite-element formulation",
      authors: ["Jeon, H. M.", "Lee, Y."],
    });
    const second = await admitText("I-0002", secondText);

    assert.equal(second.accepted, true, JSON.stringify(second.problems));
    assert.deepEqual(
      second.entries.map((entry) => entry.action),
      ["reused"],
    );
    assert.equal(second.replay, false);
    assert.deepEqual(second.problems, []);
    assert.deepEqual(second.entries, [{ position: 0, action: "reused", sourceId: "S-0001" }]);
    assert.deepEqual(second.counts, {
      imports: 1,
      sources: 0,
      versions: 0,
      authors: 0,
      authorships: 0,
      keywords: 0,
      pending: 0,
      mentions: 0,
      edges: 0,
    });
    const after = counts();
    assert.equal(after.sources, before.sources);
    assert.equal(after.versions, before.versions);
    assert.equal(after.authorships, before.authorships);
    assert.equal(after.sources, 1);
    assert.equal(after.authorships, 2);
    assert.equal(after.imports, 2);

    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(
      catalog.aliases("I-0001").map((alias) => alias.key),
      ["alice24"],
    );
    assert.deepEqual(
      catalog.aliases("I-0002").map((alias) => alias.key),
      ["survey7"],
    );
    for (const alias of [...catalog.aliases("I-0001"), ...catalog.aliases("I-0002")]) {
      assert.match(alias.rawHash, /^sha256:[0-9a-f]{64}$/);
    }
    // Both imports' keys belong to the one source, the earlier import's first.
    assert.deepEqual(catalog.importKeysBySource().get("S-0001"), ["alice24", "survey7"]);
    const reuse = catalog.state.imports.find((record) => record.id === "I-0002")?.resolutions?.[0];
    assert.deepEqual(reuse, { position: 0, action: "reused", sourceId: "S-0001" });
    // Reuse preserves both incoming attempts (S4), not only the creator's origin.
    assert.deepEqual(catalog.provenance("S-0001")?.importIds, ["I-0001", "I-0002"]);
    assert.deepEqual(catalog.provenance("S-0001")?.assertions, [
      { scheme: "doi", value: "10.1000/abc", origin: "I-0001@0" },
      { scheme: "doi", value: "10.1000/abc", origin: "I-0002@0" },
    ]);
    for (const [importId, text] of [
      ["I-0001", firstText],
      ["I-0002", secondText],
    ] as const) {
      const entry = ingestBibtex(text).entries[0];
      assert.deepEqual(
        catalog.state.imports.find((record) => record.id === importId)?.entryRecords,
        [
          {
            position: 0,
            rawText: entry?.raw,
            rawHash: entry?.rawHash,
            assertions: [
              {
                scheme: "doi",
                value: "10.1000/abc",
                origin: `${importId}@0`,
                validationStatus: "normalized",
              },
            ],
          },
        ],
      );
    }
    for (const key of [
      "sources",
      "versions",
      "authors",
      "authorships",
      "edges",
      "mentions",
      "pending",
      "keywordLabels",
    ] as const) {
      assert.deepEqual(catalog.state[key], original[key], key);
    }
  });
});

describe("case 2: replaying the same input and position", () => {
  it("adds no source, authorship, edge, mention or import", async () => {
    const text = bibtexEntry({
      key: "jeon2015",
      doi: "10.1000/abc",
      authors: ["Jeon, H. M.", "Lee, Y."],
    });
    await admitText("I-0001", text);
    const before = counts();

    const replay = await admitText("I-0001", text);

    assert.equal(replay.replay, true);
    assert.deepEqual(counts(), before);
    assert.deepEqual(replay.counts, {
      imports: 0,
      sources: 0,
      versions: 0,
      authors: 0,
      authorships: 0,
      keywords: 0,
      pending: 0,
      mentions: 0,
      edges: 0,
    });
  });
});

describe("case 3: an extracted reference and a provider entry for one work", () => {
  it("resolves both to one source, keeps one typed edge and the distinct mentions", async () => {
    await admitText(
      "I-0001",
      [
        bibtexEntry({ key: "cited", doi: "10.1000/cited", title: "The cited work" }),
        bibtexEntry({ key: "citing", doi: "10.1000/citing", title: "The citing work" }),
      ].join("\n"),
    );
    const references = ingestExtractedReferences(
      JSON.stringify({
        document: "citing",
        references: [{ position: 0, rawText: "Doe (2015). The cited work.", doi: "10.1000/cited" }],
      }),
    );
    const admitted = await admitReferences({
      root,
      importId: "I-0002",
      format: "extracted-references",
      adapterVersion: references.adapterVersion,
      payloadHash: references.payloadHash,
      entries: references.entries,
      state: loadLibraryState(root),
      citingVersionId: "V-0002",
      locatorOf: () => LOCATOR,
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(admitted.accepted, true, JSON.stringify(admitted.problems));
    const before = counts();

    const providerPayload = ingestProviderJson(
      JSON.stringify({
        status: "ok",
        message: {
          items: [
            {
              DOI: "10.1000/cited",
              title: ["The cited work"],
              author: [{ family: "Doe", given: "J." }],
              issued: { "date-parts": [[2015]] },
              type: "journal-article",
            },
          ],
        },
      }),
      { provider: "crossref" },
    );
    const provider = await admitImport({
      root,
      importId: "I-0003",
      format: "provider-json",
      adapterVersion: providerPayload.adapterVersion,
      payloadHash: providerPayload.payloadHash,
      entries: providerPayload.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
      ...(providerPayload.provider === undefined ? {} : { provider: providerPayload.provider }),
      ...(providerPayload.coverage === undefined ? {} : { coverage: providerPayload.coverage }),
    });

    assert.equal(provider.accepted, true, JSON.stringify(provider.problems));
    assert.deepEqual(
      provider.entries.map((entry) => [entry.action, entry.sourceId]),
      [["reused", "S-0001"]],
    );
    const after = counts();
    assert.equal(after.sources, before.sources);
    assert.equal(after.edges, 1);
    assert.equal(after.mentions, 1);

    const catalog = LibraryCatalog.open(root);
    const incoming = catalog.incomingCitations("S-0001");
    assert.equal(incoming.length, 1);
    assert.deepEqual(
      incoming[0]?.mentions.map((mention) => mention.locator),
      [LOCATOR],
    );
    const providerImport = catalog.state.imports.find((record) => record.id === "I-0003");
    assert.equal(providerImport?.provider, "crossref");
    assert.equal(providerImport?.coverage?.returned, 1);
  });
});

describe("case 5: the same citekey naming different works", () => {
  it("keeps two sources and two import-scoped aliases without overwriting either", async () => {
    await admitText(
      "I-0001",
      bibtexEntry({ key: "smith24", doi: "10.1000/one", title: "The first paper" }),
    );
    await admitText(
      "I-0002",
      bibtexEntry({ key: "smith24", doi: "10.1000/two", title: "The second paper" }),
    );

    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(
      catalog.state.sources.map((source) => source.id),
      ["S-0001", "S-0002"],
    );
    assert.deepEqual(
      catalog.aliases("I-0001").map((alias) => alias.key),
      ["smith24"],
    );
    assert.deepEqual(
      catalog.aliases("I-0002").map((alias) => alias.key),
      ["smith24"],
    );
    assert.deepEqual(
      catalog.state.sources.map((source) => source.title),
      ["The first paper", "The second paper"],
    );
    assert.deepEqual(
      catalog.state.imports.find((record) => record.id === "I-0002")?.resolutions?.[0],
      { position: 0, action: "admitted-new", sourceId: "S-0002", versionId: "V-0002" },
    );
  });
});

describe("case 6: no identifier, a similar title or an ambiguous identifier", () => {
  it("reuses the source whose normalized title and year agree, without inserting a duplicate", async () => {
    await admitText("I-0001", bibtexEntry({ key: "a", doi: "10.1000/abc" }));
    const before = counts();

    // The last rung of the owner's identity ladder: no identifier matches, the title
    // key is equal and the declared year agrees, so it is the same work.
    const reused = await admitText(
      "I-0002",
      bibtexEntry({ key: "b", title: "a hybrid finite-element formulation.", year: "2015" }),
    );

    assert.deepEqual(
      reused.entries.map((entry) => [entry.action, entry.sourceId]),
      [["reused", "S-0001"]],
    );
    assert.deepEqual(counts(), { ...before, imports: 2 });
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(
      catalog.state.sources.map((source) => source.id),
      ["S-0001"],
      "no duplicate source was inserted",
    );
    assert.deepEqual(catalog.pendingReferences(), [], "nothing was left pending");
  });

  it("proposes a candidate on a similar title without inserting a duplicate source", async () => {
    await admitText("I-0001", bibtexEntry({ key: "a", doi: "10.1000/abc" }));
    const before = counts();

    // Same title key, but the declared years contradict: the title rung must not merge.
    const pending = await admitText(
      "I-0002",
      bibtexEntry({ key: "b", title: "a hybrid finite-element formulation.", year: "1999" }),
    );

    assert.deepEqual(
      pending.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "no-identifier-match"]],
    );
    assert.deepEqual(counts(), { ...before, pending: 1, imports: 2 });
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(catalog.pendingReferences()[0]?.candidateIds, ["S-0001"]);
  });

  it("keeps an identifier that two canonical sources share pending as ambiguous", async () => {
    await admitText("I-0001", bibtexEntry({ key: "a", doi: "10.1000/abc" }));
    // A legacy duplicate written outside the protocol: the resolver must not
    // choose between them, and must not merge them.
    const duplicate: SourceRecord = {
      recordVersion: LIBRARY_RECORD_VERSION,
      id: "S-0002",
      title: "Another work with the same identifier",
      workKind: "article",
      externalIds: [{ scheme: "doi", value: "10.1000/abc", origin: "legacy" }],
      keywordLabels: [],
      collectionIds: [],
      provenance: { importId: "I-0000", origin: "legacy" },
    };
    writeFileSync(
      join(root, "library", "sources", "S-0002.json"),
      JSON.stringify(duplicate, null, 2),
    );
    const before = counts();

    const pending = await admitText("I-0002", bibtexEntry({ key: "c", doi: "10.1000/ABC" }));

    assert.deepEqual(
      pending.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "ambiguous-identifier"]],
    );
    assert.deepEqual(counts(), { ...before, pending: 1, imports: 2 });
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(catalog.pendingReferences()[0]?.candidateIds, ["S-0001", "S-0002"]);
    assert.deepEqual(
      catalog.state.sources.map((source) => source.id),
      ["S-0001", "S-0002"],
    );
  });
});

describe("case 7: the same DOI with incompatible metadata", () => {
  it("keeps the conflict visible and leaves the accepted fields untouched", async () => {
    await admitText(
      "I-0001",
      bibtexEntry({ key: "a", doi: "10.1000/abc", title: "The accepted title" }),
    );
    const before = counts();

    const pending = await admitText(
      "I-0002",
      bibtexEntry({ key: "b", doi: "10.1000/abc", title: "A materially different title" }),
    );

    assert.deepEqual(
      pending.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "metadata-conflict"]],
    );
    assert.deepEqual(counts(), { ...before, pending: 1, imports: 2 });
    const catalog = LibraryCatalog.open(root);
    assert.equal(catalog.source("S-0001")?.title, "The accepted title");
    assert.deepEqual(
      catalog.source("S-0001")?.externalIds.map((id) => id.origin),
      ["I-0001@0"],
    );
    const pendingRecord = catalog.pendingReferences()[0];
    assert.equal(pendingRecord?.reason, "metadata-conflict");
    assert.match(pendingRecord?.detail ?? "", /title/);
  });
});
