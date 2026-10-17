/**
 * Reference admission — ARCHITECTURE.md §22.2.1/§22.2.3, ADR-0005.
 *
 * A citation is not support (EvidenceLink) and a citation edge is not a claim.
 * This route keeps the three relations apart: an extracted reference becomes a
 * mention with its raw text and locator, a resolved reference becomes one edge
 * per (citing version, cited source, relation), and a reference that does not
 * resolve stays pending without inventing a canonical source.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FRAGMENT_SPEC } from "@gentle-science/core";
import { FileLedger } from "@gentle-science/ledger";
import { ingestExtractedReferences } from "./adapters.js";
import { admitImport, admitReferences, type LibraryState } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import type {
  CitationEdgeRecord,
  CitationMentionRecord,
  PendingRecord,
  SourceRecord,
} from "./records.js";

const ACTOR = { id: "agent-1", session: "ses-1" };
const TS = "2026-10-17T12:00:00.000Z";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gentle-refs-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function filesIn(...segments: string[]): string[] {
  const directory = join(root, ...segments);
  return existsSync(directory) ? readdirSync(directory).sort() : [];
}

function readRecord<T>(...segments: string[]): T {
  return JSON.parse(readFileSync(join(root, ...segments), "utf8")) as T;
}

function bibtex(entries: readonly { key: string; doi: string; title: string }[]): string {
  return entries
    .map(
      (entry) =>
        `@article{${entry.key},\n  title = {${entry.title}},\n  doi = {${entry.doi}},\n  author = {Doe, J.}\n}\n`,
    )
    .join("\n");
}

/** Admit the cited work (S-0001/V-0001) and the citing work (S-0002/V-0002). */
async function seedTwoWorks(): Promise<void> {
  const text = bibtex([
    { key: "cited", doi: "10.1000/cited", title: "The cited work" },
    { key: "citing", doi: "10.1000/citing", title: "The citing work" },
  ]);
  const ingested = ingestBibtex(text);
  const outcome = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: { sources: [] },
    actor: ACTOR,
    ts: TS,
  });
  assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
  assert.deepEqual(outcome.counts.sources, 2);
}

function references(payload: unknown): ReturnType<typeof ingestExtractedReferences> {
  return ingestExtractedReferences(JSON.stringify(payload));
}

function stateFromDisk(): LibraryState {
  return {
    sources: filesIn("library", "sources").map((file) => ({
      source: readRecord<SourceRecord>("library", "sources", file),
    })),
    edges: filesIn("library", "edges").map((file) =>
      readRecord<CitationEdgeRecord>("library", "edges", file),
    ),
    pending: filesIn("library", "pending").map((file) =>
      readRecord<PendingRecord>("library", "pending", file),
    ),
  };
}

const LOCATOR = {
  assetId: `sha256:${"c".repeat(64)}`,
  selectors: [
    {
      type: "FragmentSelector" as const,
      conformsTo: FRAGMENT_SPEC.pdf,
      value: "page=9&viewrect=1,2,3,4",
    },
  ],
};

describe("admitReferences", () => {
  it("creates one edge and one mention for a resolved reference", async () => {
    await seedTwoWorks();
    const ingested = references({
      document: "citing",
      references: [
        { position: 0, rawText: "Doe, J. (2015). The cited work.", doi: "10.1000/cited" },
      ],
    });
    const outcome = await admitReferences({
      root,
      importId: "I-0002",
      format: "extracted-references",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: stateFromDisk(),
      citingVersionId: "V-0002",
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.deepEqual(outcome.entries, [
      { position: 0, action: "reused", sourceId: "S-0001", edgeId: "E-0001", mentionId: "M-0001" },
    ]);
    assert.equal(outcome.counts.sources, 0);
    assert.equal(outcome.counts.edges, 1);
    assert.equal(outcome.counts.mentions, 1);
    assert.deepEqual(filesIn("library", "edges"), ["E-0001.json"]);
    assert.deepEqual(filesIn("library", "mentions"), ["M-0001.json"]);

    const edge = readRecord<CitationEdgeRecord>("library", "edges", "E-0001.json");
    assert.equal(edge.citingVersionId, "V-0002");
    assert.equal(edge.citedSourceId, "S-0001");
    assert.equal(edge.relation, "cites");
    // A citation edge never carries a cited version it does not know.
    assert.equal(edge.citedVersionId, undefined);

    const mention = readRecord<CitationMentionRecord>("library", "mentions", "M-0001.json");
    assert.equal(mention.edgeId, "E-0001");
    assert.equal(mention.importId, "I-0002");
    assert.deepEqual((await new FileLedger(root).check()).drift, []);
  });

  it("keeps two mentions of the same target under one edge in one import", async () => {
    await seedTwoWorks();
    const ingested = references({
      document: "citing",
      references: [
        { position: 0, rawText: "First mention.", doi: "10.1000/cited" },
        { position: 1, rawText: "Second mention.", doi: "https://doi.org/10.1000/CITED" },
      ],
    });
    const outcome = await admitReferences({
      root,
      importId: "I-0002",
      format: "extracted-references",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: stateFromDisk(),
      citingVersionId: "V-0002",
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(outcome.counts.edges, 1);
    assert.equal(outcome.counts.mentions, 2);
    assert.deepEqual(filesIn("library", "edges"), ["E-0001.json"]);
    const second = readRecord<CitationMentionRecord>("library", "mentions", "M-0002.json");
    assert.equal(second.edgeId, "E-0001");
    assert.equal(second.rawText, "Second mention.");
  });

  it("reuses the existing edge when a later import mentions the same target", async () => {
    await seedTwoWorks();
    const first = references({
      document: "citing",
      references: [{ position: 0, rawText: "First.", doi: "10.1000/cited" }],
    });
    await admitReferences({
      root,
      importId: "I-0002",
      format: "extracted-references",
      adapterVersion: first.adapterVersion,
      payloadHash: first.payloadHash,
      entries: first.entries,
      state: stateFromDisk(),
      citingVersionId: "V-0002",
      actor: ACTOR,
      ts: TS,
    });

    const second = references({
      document: "citing",
      references: [{ position: 4, rawText: "Another occurrence.", doi: "10.1000/cited" }],
    });
    const outcome = await admitReferences({
      root,
      importId: "I-0003",
      format: "extracted-references",
      adapterVersion: second.adapterVersion,
      payloadHash: second.payloadHash,
      entries: second.entries,
      state: stateFromDisk(),
      citingVersionId: "V-0002",
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(outcome.counts.edges, 0);
    assert.equal(outcome.counts.mentions, 1);
    assert.deepEqual(filesIn("library", "edges"), ["E-0001.json"]);
    const mention = readRecord<CitationMentionRecord>("library", "mentions", "M-0002.json");
    assert.equal(mention.edgeId, "E-0001");
  });

  it("keeps an unresolved reference pending without creating a source or an edge", async () => {
    await seedTwoWorks();
    const ingested = references({
      document: "citing",
      references: [{ position: 0, rawText: "Some unidentifiable reference." }],
    });
    const outcome = await admitReferences({
      root,
      importId: "I-0002",
      format: "extracted-references",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: stateFromDisk(),
      citingVersionId: "V-0002",
      actor: ACTOR,
      ts: TS,
    });

    assert.deepEqual(
      outcome.entries.map((entry) => [entry.action, entry.reason]),
      [["pending", "no-identifier-match"]],
    );
    assert.deepEqual(filesIn("library", "sources"), ["S-0001.json", "S-0002.json"]);
    assert.deepEqual(filesIn("library", "edges"), []);
    assert.deepEqual(filesIn("library", "mentions"), []);
    assert.deepEqual(filesIn("library", "pending"), ["Q-0001.json"]);
  });

  it("keeps a reference with an unknown identifier pending instead of admitting a source", async () => {
    await seedTwoWorks();
    const ingested = references({
      document: "citing",
      references: [{ position: 0, rawText: "A work nobody imported.", doi: "10.1000/unknown" }],
    });
    const outcome = await admitReferences({
      root,
      importId: "I-0002",
      format: "extracted-references",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: stateFromDisk(),
      citingVersionId: "V-0002",
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(outcome.counts.sources, 0);
    assert.equal(outcome.counts.edges, 0);
    assert.deepEqual(
      outcome.entries.map((entry) => entry.action),
      ["pending"],
    );
  });

  it("carries the structural locator on the mention", async () => {
    await seedTwoWorks();
    const ingested = references({
      document: "citing",
      references: [{ position: 0, rawText: "Located reference.", doi: "10.1000/cited" }],
    });
    await admitReferences({
      root,
      importId: "I-0002",
      format: "extracted-references",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: stateFromDisk(),
      citingVersionId: "V-0002",
      locatorOf: () => LOCATOR,
      actor: ACTOR,
      ts: TS,
    });

    const mention = readRecord<CitationMentionRecord>("library", "mentions", "M-0001.json");
    assert.deepEqual(mention.locator, LOCATOR);
    assert.equal(mention.position, 0);
  });

  it("replays a reference import without adding a second mention or edge", async () => {
    await seedTwoWorks();
    const ingested = references({
      document: "citing",
      references: [{ position: 0, rawText: "Once.", doi: "10.1000/cited" }],
    });
    const request = {
      root,
      importId: "I-0002",
      format: "extracted-references" as const,
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: stateFromDisk(),
      citingVersionId: "V-0002",
      actor: ACTOR,
      ts: TS,
    };
    const first = await admitReferences(request);
    assert.equal(first.replay, false);
    const second = await admitReferences(request);

    assert.equal(second.replay, true);
    assert.equal(second.counts.mentions, 0);
    assert.equal(second.counts.edges, 0);
    assert.deepEqual(filesIn("library", "mentions"), ["M-0001.json"]);
    assert.deepEqual(filesIn("library", "edges"), ["E-0001.json"]);
  });
});
