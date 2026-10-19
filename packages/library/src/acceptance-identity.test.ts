/**
 * Acceptance cases 4, 8, 9, 10 and 13 of ARCHITECTURE.md §22.2.3.
 *
 * These pin the cases about what must NOT happen: an unresolved reference never
 * becomes a source, a shared name never merges people, similar labels never
 * collapse into one concept, a provider response never overwrites accepted
 * fields or implies "no citations", and a rejected admission mutates nothing.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FRAGMENT_SPEC } from "@gentle-science/core";
import { ingestCslJson, ingestExtractedReferences, ingestProviderJson } from "./adapters.js";
import { type AdmissionOutcome, admitImport, admitReferences } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { LibraryCatalog, loadLibraryState } from "./catalog.js";

const ACTOR = { id: "agent-1" };
const TS = "2026-10-17T12:00:00.000Z";
const LOCATOR = {
  assetId: `sha256:${"f".repeat(64)}`,
  selectors: [
    {
      type: "FragmentSelector" as const,
      conformsTo: FRAGMENT_SPEC.pdf,
      value: "page=4&viewrect=0,0,8,8",
    },
  ],
};

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gentle-identity-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function counts() {
  const state = LibraryCatalog.open(root).state;
  return {
    sources: state.sources.length,
    authors: state.authors.length,
    authorships: state.authorships.length,
    edges: state.edges.length,
    mentions: state.mentions.length,
    pending: state.pending.length,
    imports: state.imports.length,
    labels: state.keywordLabels.length,
  };
}

function bibtexEntry(options: {
  readonly key: string;
  readonly doi?: string;
  readonly title?: string;
  readonly authors?: readonly string[];
  readonly keywords?: string;
}): string {
  return `@article{${options.key},
  title = {${options.title ?? "A study"}},
  ${options.doi === undefined ? "" : `doi = {${options.doi}},`}
  author = {${(options.authors ?? ["Doe, J."]).join(" and ")}},
  year = 2015${options.keywords === undefined ? "" : `,\n  keywords = {${options.keywords}}`}
}
`;
}

async function admitText(importId: string, text: string): Promise<AdmissionOutcome> {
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
  });
}

async function admitRefs(
  importId: string,
  references: readonly { position: number; rawText: string; doi?: string }[],
  citingVersionId: string,
): Promise<AdmissionOutcome> {
  const ingested = ingestExtractedReferences(JSON.stringify({ references }));
  return admitReferences({
    root,
    importId,
    format: "extracted-references",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    citingVersionId,
    locatorOf: () => LOCATOR,
    actor: ACTOR,
    ts: TS,
  });
}

describe("case 4: a reference that starts unresolved and is later resolved", () => {
  it("keeps the pending record and links the resolved reference without duplication", async () => {
    await admitText("I-0001", bibtexEntry({ key: "citing", doi: "10.1000/citing" }));
    const unresolved = await admitRefs(
      "I-0002",
      [{ position: 3, rawText: "Smith, A. (2024). A study of something." }],
      "V-0001",
    );
    assert.deepEqual(
      unresolved.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "no-identifier-match"]],
    );
    const pendingBefore = LibraryCatalog.open(root).pendingReferences();
    assert.equal(pendingBefore.length, 1);

    await admitText(
      "I-0003",
      bibtexEntry({ key: "smith24", doi: "10.1000/smith", title: "A study of something" }),
    );
    const resolved = await admitRefs(
      "I-0004",
      [
        {
          position: 3,
          rawText: "Smith, A. (2024). A study of something.",
          doi: "10.1000/smith",
        },
      ],
      "V-0001",
    );

    assert.deepEqual(
      resolved.entries.map((entry) => [entry.action, entry.sourceId]),
      [["reused", "S-0002"]],
    );
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(
      catalog.state.sources.map((source) => source.id),
      ["S-0001", "S-0002"],
    );
    assert.equal(catalog.state.edges.length, 1);
    assert.equal(catalog.state.mentions.length, 1);
    // The original pending record is history, not a stale authority to delete.
    assert.equal(catalog.pendingReferences().length, 1);
    assert.equal(
      catalog.pendingReferences()[0]?.rawText,
      "Smith, A. (2024). A study of something.",
    );
    assert.deepEqual(
      catalog.incomingCitations("S-0002")[0]?.mentions.map((m) => m.locator),
      [LOCATOR],
    );
  });
});

describe("case 8: homonyms, initials and incompatible ORCIDs", () => {
  it("keeps a conflicting ORCID at an existing work's author position pending", async () => {
    const ingest = (orcid: string) =>
      ingestCslJson(
        JSON.stringify([
          {
            id: "paper",
            title: "The accepted work",
            DOI: "10.1000/work",
            author: [{ family: "Smith", given: "J.", ORCID: orcid }],
          },
        ]),
      );
    const acceptedOrcid = "0000-0002-1825-0097";
    const conflictingOrcid = "0000-0002-1694-233X";
    const first = ingest(acceptedOrcid);
    const request = {
      root,
      importId: "I-0001",
      format: "csl-json" as const,
      adapterVersion: first.adapterVersion,
      payloadHash: first.payloadHash,
      entries: first.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
    };
    assert.equal((await admitImport(request)).accepted, true);
    const before = LibraryCatalog.open(root).state;
    const conflict = ingest(conflictingOrcid);
    const outcome = await admitImport({
      ...request,
      importId: "I-0002",
      payloadHash: conflict.payloadHash,
      entries: conflict.entries,
      state: loadLibraryState(root),
    });
    assert.equal(outcome.accepted, true, outcome.problems.join("; "));
    assert.deepEqual(outcome.entries, [
      {
        position: 0,
        action: "pending",
        pendingId: "Q-0001",
        reason: "author-ambiguity",
      },
    ]);
    assert.deepEqual(outcome.counts, {
      imports: 1,
      sources: 0,
      versions: 0,
      authors: 0,
      authorships: 0,
      keywords: 0,
      pending: 1,
      mentions: 0,
      edges: 0,
    });
    const catalog = LibraryCatalog.open(root);
    for (const key of [
      "sources",
      "versions",
      "authors",
      "authorships",
      "keywordLabels",
      "edges",
      "mentions",
    ] as const) {
      assert.deepEqual(catalog.state[key], before[key], key);
    }
    const pending = catalog.pendingReferences()[0];
    assert.equal(pending?.reason, "author-ambiguity");
    assert.equal(pending?.importId, "I-0002");
    assert.equal(pending?.position, 0);
    assert.equal(pending?.payloadHash, conflict.entries[0]?.rawHash);
    assert.equal(pending?.rawText, conflict.entries[0]?.raw);
    assert.deepEqual(pending?.candidateIds, ["S-0001"]);
    assert.match(pending?.detail ?? "", /position 1/);
    assert.ok(pending?.detail?.includes(acceptedOrcid));
    assert.ok(pending?.detail?.includes(conflictingOrcid));
    const same = await admitImport({
      ...request,
      importId: "I-0003",
      state: loadLibraryState(root),
    });
    assert.equal(same.accepted, true);
    assert.deepEqual(same.entries, [{ position: 0, action: "reused", sourceId: "S-0001" }]);
    assert.deepEqual(LibraryCatalog.open(root).state.authors, before.authors);
    assert.deepEqual(LibraryCatalog.open(root).state.authorships, before.authorships);
  });

  it("records identifier validation status without claiming external verification", async () => {
    const ingested = ingestCslJson(
      JSON.stringify([
        {
          id: "normalized",
          title: "Normalized assertions",
          DOI: "https://doi.org/10.1000/WORK",
          author: [{ family: "Smith", given: "J.", ORCID: "0000-0002-1825-0097" }],
        },
        {
          id: "declared",
          title: "An unnormalizable declaration",
          DOI: "raw-declaration",
        },
      ]),
    );
    const outcome = await admitImport({
      root,
      importId: "I-0001",
      format: "csl-json",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
      policy: { admitWithoutIdentifier: true },
    });
    assert.equal(outcome.accepted, true, outcome.problems.join("; "));
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(catalog.source("S-0001")?.externalIds, [
      {
        scheme: "doi",
        value: "10.1000/work",
        origin: "I-0001@0",
        validationStatus: "normalized",
      },
    ]);
    assert.deepEqual(catalog.state.authors[0]?.orcids, [
      {
        scheme: "orcid",
        value: "0000-0002-1825-0097",
        origin: "I-0001@0",
        validationStatus: "normalized",
      },
    ]);
    assert.deepEqual(catalog.source("S-0002")?.externalIds, [
      {
        scheme: "doi",
        value: "raw-declaration",
        origin: "I-0001@1",
        validationStatus: "declared",
      },
    ]);
    assert.deepEqual(
      catalog.byIdentifier("doi", "10.1000/WORK").map((source) => source.id),
      ["S-0001"],
    );
    const provider = ingestProviderJson(
      JSON.stringify({
        status: "ok",
        message: { items: [{ DOI: "10.1000/provider", title: ["A provider declaration"] }] },
      }),
      { provider: "crossref" },
    );
    const admittedProvider = await admitImport({
      root,
      importId: "I-0002",
      format: "provider-json",
      adapterVersion: provider.adapterVersion,
      payloadHash: provider.payloadHash,
      entries: provider.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
      provider: "crossref",
    });
    assert.equal(admittedProvider.accepted, true);
    assert.deepEqual(LibraryCatalog.open(root).source("S-0003")?.externalIds, [
      {
        scheme: "doi",
        value: "10.1000/provider",
        origin: "I-0002@0",
        validationStatus: "normalized",
      },
    ]);
  });

  it("never merges people by name and reuses an author only on the same ORCID", async () => {
    await admitText(
      "I-0001",
      bibtexEntry({ key: "a", doi: "10.1000/a", title: "First study", authors: ["J. Smith"] }),
    );
    await admitText(
      "I-0002",
      bibtexEntry({ key: "b", doi: "10.1000/b", title: "Second study", authors: ["J. Smith"] }),
    );

    const afterNames = counts();
    assert.equal(afterNames.authors, 2);
    assert.deepEqual(
      LibraryCatalog.open(root).state.authors.map((author) => author.orcids.length),
      [0, 0],
    );

    const csl = JSON.stringify([
      {
        id: "c",
        type: "article-journal",
        title: "A study",
        DOI: "10.1000/c",
        author: [{ family: "Smith", given: "J.", ORCID: "0000-0002-1825-0097" }],
        issued: { "date-parts": [[2015]] },
      },
    ]);
    const withOrcid = ingestCslJson(csl);
    const first = await admitImport({
      root,
      importId: "I-0003",
      format: "csl-json",
      adapterVersion: withOrcid.adapterVersion,
      payloadHash: withOrcid.payloadHash,
      entries: withOrcid.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(first.accepted, true, JSON.stringify(first.problems));
    assert.equal(counts().authors, 3);

    const sameOrcid = ingestCslJson(
      JSON.stringify([
        {
          id: "d",
          type: "article-journal",
          title: "Another study",
          DOI: "10.1000/d",
          author: [{ family: "Smith", given: "J.", ORCID: "0000-0002-1825-0097" }],
          issued: { "date-parts": [[2015]] },
        },
      ]),
    );
    const second = await admitImport({
      root,
      importId: "I-0004",
      format: "csl-json",
      adapterVersion: sameOrcid.adapterVersion,
      payloadHash: sameOrcid.payloadHash,
      entries: sameOrcid.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(second.accepted, true, JSON.stringify(second.problems));
    assert.equal(counts().authors, 3);

    const incompatible = ingestCslJson(
      JSON.stringify([
        {
          id: "e",
          type: "article-journal",
          title: "A third study",
          DOI: "10.1000/e",
          author: [{ family: "Smith", given: "J.", ORCID: "0000-0002-1694-233X" }],
          issued: { "date-parts": [[2015]] },
        },
      ]),
    );
    await admitImport({
      root,
      importId: "I-0005",
      format: "csl-json",
      adapterVersion: incompatible.adapterVersion,
      payloadHash: incompatible.payloadHash,
      entries: incompatible.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(counts().authors, 4);

    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(
      catalog.byAuthor("J. Smith").map((source) => source.id),
      ["S-0001", "S-0002", "S-0003", "S-0004", "S-0005"],
    );
  });
});

describe("case 9: similar keyword labels", () => {
  it("keeps raw labels apart and never expands synonyms in a query", async () => {
    await admitText(
      "I-0001",
      bibtexEntry({
        key: "a",
        doi: "10.1000/a",
        title: "First study",
        keywords: "finite elements",
      }),
    );
    await admitText(
      "I-0002",
      bibtexEntry({
        key: "b",
        doi: "10.1000/b",
        title: "Second study",
        keywords: "finite element method",
      }),
    );

    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(
      catalog.state.keywordLabels.map((label) => label.label),
      ["finite elements", "finite element method"],
    );
    assert.deepEqual(
      catalog.byKeyword("finite elements").map((source) => source.id),
      ["S-0001"],
    );
    assert.deepEqual(
      catalog.byKeyword("finite element method").map((source) => source.id),
      ["S-0002"],
    );
    assert.deepEqual(
      catalog.byKeyword("FEM").map((source) => source.id),
      [],
    );
    // Concept equivalence has no write path in M2a, so no label was collapsed.
    assert.equal(existsSync(join(root, "library", "concepts")), false);
  });
});

describe("case 10: a provider that disagrees or returns nothing", () => {
  it("keeps the disagreement visible and never infers “no citations”", async () => {
    await admitText("I-0001", bibtexEntry({ key: "cited", doi: "10.1000/cited" }));
    await admitText("I-0002", bibtexEntry({ key: "citing", doi: "10.1000/citing" }));
    await admitRefs(
      "I-0003",
      [{ position: 1, rawText: "Doe (2015).", doi: "10.1000/cited" }],
      "V-0002",
    );
    const before = counts();

    const disagreement = ingestProviderJson(
      JSON.stringify({
        status: "ok",
        message: {
          items: [{ DOI: "10.1000/cited", title: ["A different provider title"] }],
        },
      }),
      { provider: "crossref" },
    );
    const conflict = await admitImport({
      root,
      importId: "I-0004",
      format: "provider-json",
      adapterVersion: disagreement.adapterVersion,
      payloadHash: disagreement.payloadHash,
      entries: disagreement.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
      ...(disagreement.provider === undefined ? {} : { provider: disagreement.provider }),
      ...(disagreement.coverage === undefined ? {} : { coverage: disagreement.coverage }),
    });
    assert.deepEqual(
      conflict.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "metadata-conflict"]],
    );
    assert.equal(
      LibraryCatalog.open(root).source("S-0001")?.title,
      "A study",
      "the accepted title is never overwritten by a provider",
    );

    const empty = ingestProviderJson(JSON.stringify({ status: "ok", message: { items: [] } }), {
      provider: "crossref",
    });
    const zero = await admitImport({
      root,
      importId: "I-0005",
      format: "provider-json",
      adapterVersion: empty.adapterVersion,
      payloadHash: empty.payloadHash,
      entries: empty.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
      ...(empty.provider === undefined ? {} : { provider: empty.provider }),
      ...(empty.coverage === undefined ? {} : { coverage: empty.coverage }),
    });

    assert.equal(zero.accepted, true, JSON.stringify(zero.problems));
    const after = counts();
    assert.equal(after.edges, before.edges);
    assert.equal(after.mentions, before.mentions);
    const catalog = LibraryCatalog.open(root);
    const zeroImport = catalog.state.imports.find((record) => record.id === "I-0005");
    assert.equal(zeroImport?.coverage?.returned, 0);
    assert.equal(zeroImport?.provider, "crossref");
    assert.equal(catalog.incomingCitations("S-0001").length, 1);
  });
});

describe("case 13: a rejected admission", () => {
  it("accounts for a missing title per entry and rejects a later import ID collision without mutation", async () => {
    const before = counts();
    const invalidRaw = "@misc{broken, author = {Doe, J.}}";
    const sibling = bibtexEntry({
      key: "sibling",
      doi: "10.1000/sibling",
      title: "The valid sibling",
    });
    const invalid = ingestBibtex(`${invalidRaw}\n${sibling}`);
    const accounted = await admitImport({
      root,
      importId: "I-0001",
      format: "bibtex",
      adapterVersion: invalid.adapterVersion,
      payloadHash: invalid.payloadHash,
      entries: invalid.entries,
      state: { sources: [] },
      policy: { admitWithoutIdentifier: true },
      actor: ACTOR,
      ts: TS,
    });

    // Missing-title metadata is an entry-level abstention (S3), not a
    // transaction-integrity rejection. Its valid sibling must still commit.
    assert.equal(accounted.accepted, true);
    assert.equal(accounted.replay, false);
    assert.deepEqual(accounted.problems, []);
    assert.deepEqual(accounted.entries, [
      { position: 0, action: "pending", pendingId: "Q-0001", reason: "metadata-conflict" },
      { position: 1, action: "admitted-new", sourceId: "S-0001", versionId: "V-0001" },
    ]);
    assert.deepEqual(accounted.counts, {
      imports: 1,
      sources: 1,
      versions: 1,
      authors: 1,
      authorships: 1,
      keywords: 0,
      pending: 1,
      mentions: 0,
      edges: 0,
    });
    assert.deepEqual(counts(), {
      ...before,
      sources: 1,
      authors: 1,
      authorships: 1,
      imports: 1,
      pending: 1,
    });
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(catalog.problems, []);
    assert.equal(catalog.source("S-0001")?.title, "The valid sibling");
    assert.equal(catalog.state.versions.length, 1);
    const pending = catalog.pendingReferences()[0];
    assert.equal(pending?.rawText, invalidRaw);
    assert.equal(pending?.payloadHash, invalid.entries[0]?.rawHash);
    assert.equal(pending?.position, 0);
    assert.equal(pending?.importId, "I-0001");
    assert.equal(pending?.reason, "metadata-conflict");
    assert.deepEqual(pending?.candidateIds, []);
    assert.match(pending?.detail ?? "", /broken/);
    assert.match(pending?.detail ?? "", /title/);
    assert.deepEqual(
      catalog.state.imports[0]?.entryRecords?.map(({ position, rawText, rawHash }) => ({
        position,
        rawText,
        rawHash,
      })),
      invalid.entries.map(({ position, raw, rawHash }) => ({ position, rawText: raw, rawHash })),
    );
    assert.equal(existsSync(join(root, "library", "imports")), true);

    const valid = await admitText("I-0002", bibtexEntry({ key: "ok", doi: "10.1000/ok" }));
    assert.equal(valid.accepted, true, JSON.stringify(valid.problems));
    assert.equal(counts().sources, 2);
    assert.deepEqual(valid.entries, [
      { position: 0, action: "admitted-new", sourceId: "S-0002", versionId: "V-0002" },
    ]);
    assert.deepEqual(valid.counts, {
      imports: 1,
      sources: 1,
      versions: 1,
      authors: 1,
      authorships: 1,
      keywords: 0,
      pending: 0,
      mentions: 0,
      edges: 0,
    });
    const beforeCollision = LibraryCatalog.open(root).snapshot();

    const colliding = await admitText(
      "I-0002",
      bibtexEntry({ key: "other", doi: "10.1000/other" }),
    );
    assert.equal(colliding.accepted, false);
    assert.ok(colliding.problems.some((problem) => problem.includes("already exists")));
    assert.deepEqual(counts(), {
      ...before,
      sources: 2,
      authors: 2,
      authorships: 2,
      imports: 2,
      pending: 1,
    });
    assert.deepEqual(colliding.counts, {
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
    assert.equal(LibraryCatalog.open(root).snapshot(), beforeCollision);
  });
});
