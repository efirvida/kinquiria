/**
 * Acceptance case 12 of ARCHITECTURE.md §22.2.3: a wrong merge, then a split.
 *
 * The merge is an append-only decision, not a rewrite. History stays readable,
 * the mapping reverses through a second decision, and every version, edge and
 * mention keeps pointing at the id it was recorded on. What points at a
 * superseded id is reported for explicit rebinding.
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FRAGMENT_SPEC } from "@gentle-science/core";
import { canonicalJson, FileLedger, revisionHash, sha256Hex } from "@gentle-science/ledger";
import { ingestExtractedReferences } from "./adapters.js";
import { admitImport, admitReferences } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { LibraryCatalog, loadLibraryState } from "./catalog.js";
import { type IdentityRequest, recordIdentityDecision } from "./identity-ops.js";
import { attachVersion } from "./versions.js";

const ACTOR = { id: "agent-1" };
const TS = "2026-10-17T12:00:00.000Z";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gentle-merge-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function admit(importId: string, text: string): Promise<void> {
  const ingested = ingestBibtex(text);
  const outcome = await admitImport({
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
  assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
}

function entry(key: string, doi: string, title: string): string {
  return `@article{${key},\n  title = {${title}},\n  doi = {${doi}},\n  author = {Doe, J.}\n}\n`;
}

function fileBytes(...segments: string[]): string {
  return readFileSync(join(root, ...segments), "utf8");
}

describe("case 12: a wrong merge and its split", () => {
  it("keeps the baseline snapshot shape without identity history", async () => {
    const empty = {
      sources: [],
      versions: [],
      authors: [],
      authorships: [],
      keywordLabels: [],
      pending: [],
      edges: [],
      mentions: [],
      imports: [],
    };
    assert.equal(LibraryCatalog.open(root).snapshot(), canonicalJson(empty));
    await admit("I-0001", entry("a", "10.1000/a", "The first work"));
    const catalog = LibraryCatalog.open(root);
    const {
      sources,
      versions,
      authors,
      authorships,
      keywordLabels,
      pending,
      edges,
      mentions,
      imports,
    } = catalog.state;
    assert.equal(
      catalog.snapshot(),
      canonicalJson({
        sources,
        versions,
        authors,
        authorships,
        keywordLabels,
        pending,
        edges,
        mentions,
        imports,
      }),
    );
    assert.equal(catalog.byIdentifier("doi", "https://doi.org/10.1000/A")[0]?.id, "S-0001");
    assert.equal(catalog.source("S-0001")?.title, "The first work");
    assert.deepEqual(
      catalog.versionsOf("S-0001").map((version) => version.id),
      ["V-0001"],
    );
    assert.deepEqual(catalog.incomingCitations("S-0001"), []);
    assert.deepEqual(catalog.outgoingCitations("V-0001"), []);
  });

  it("reverses the later merge without destroying the earlier equivalence group", async () => {
    await admit("I-0001", entry("a", "10.1000/a", "The first work"));
    await admit("I-0002", entry("b", "10.1000/b", "The second work"));
    await admit("I-0003", entry("c", "10.1000/c", "The third work"));
    const before = LibraryCatalog.open(root).state;
    const request = {
      root,
      kind: "merge" as const,
      subjectSourceId: "S-0002",
      otherSourceIds: ["S-0003"],
      reason: "C belongs with B",
      actor: ACTOR,
      ts: TS,
    };
    const first = await recordIdentityDecision(request);
    assert.equal(first.accepted, true);
    const second = await recordIdentityDecision({
      ...request,
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0002"],
      reason: "B belongs with A",
    });
    assert.equal(second.accepted, true);
    const merged = LibraryCatalog.open(root);
    assert.deepEqual(
      before.sources.map((source) => merged.currentSourceId(source.id)),
      ["S-0001", "S-0001", "S-0001"],
    );
    const split = await recordIdentityDecision({
      ...request,
      kind: "split",
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0002"],
      reason: "undo only the second decision",
      note: `reverses ${second.eventId}`,
    });
    assert.equal(split.accepted, true);
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(
      before.sources.map((source) => catalog.currentSourceId(source.id)),
      ["S-0001", "S-0002", "S-0002"],
    );
    assert.deepEqual(catalog.state.sources, before.sources);
    assert.deepEqual(catalog.state.versions, before.versions);
    assert.deepEqual(
      catalog.identityHistory("S-0003").map((event) => event.id),
      [first.eventId],
    );
    const watermark = new FileLedger(root).watermark();
    const replay = await recordIdentityDecision(request);
    assert.equal(replay.eventId, first.eventId);
    assert.equal(replay.replay, true);
    assert.deepEqual(new FileLedger(root).watermark(), watermark);
    assert.equal(LibraryCatalog.open(root).currentSourceId("S-0003"), "S-0002");
  });

  it("preserves consulted evidence, assets and revision-bound checks through a correction", async () => {
    await admit("I-0001", entry("a", "10.1000/a", "The first work"));
    await admit("I-0002", entry("b", "10.1000/b", "The second work"));
    const attached = await attachVersion({
      root,
      sourceId: "S-0002",
      versionKind: "preprint",
      asset: { mediaType: "application/pdf", byteHash: sha256Hex("consulted PDF bytes") },
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(attached.accepted, true);
    const locator = {
      assetId: sha256Hex("consulted PDF bytes"),
      selectors: [{ type: "TextQuoteSelector", exact: "The observed result" }],
    };
    const claim = { kind: "claim", id: "C-0001", text: "A bounded claim", questionIds: ["Q-0001"] };
    const link = {
      kind: "evidence-link",
      id: "EL-0001",
      claimId: "C-0001",
      relation: "supports",
      target: { kind: "source", id: "S-0002" },
      sourceVersionId: attached.versionId,
      locator,
    };
    const bytes = (record: object) => `${JSON.stringify(record)}\n`;
    const check = {
      kind: "check",
      id: "CHK-0001",
      dimension: "semantic-support",
      subject: { kind: "evidence-link", id: "EL-0001", revision: sha256Hex(bytes(link)) },
      inputs: [{ kind: "claim", id: "C-0001", revision: sha256Hex(bytes(claim)) }],
      procedure: { id: "fixture", version: "1" },
      performedBy: { id: "reviewer-1", exposure: "blind" },
      outcome: "pass",
      reason: "Checked against the consulted version",
      limitations: ["fixture"],
    };
    const ledger = new FileLedger(root);
    await ledger.reindex();
    const sourceRevision = ledger.indexedEntity("library/sources/S-0002.json")?.byteHash;
    assert.ok(sourceRevision);
    const sourceCheck = {
      ...check,
      id: "CHK-0002",
      subject: { kind: "source", id: "S-0002", revision: sourceRevision },
    };
    const records = [claim, link, check, sourceCheck];
    const paths = [
      "claims/C-0001.json",
      "evidence-links/EL-0001.json",
      "checks/CHK-0001.json",
      "checks/CHK-0002.json",
    ];
    const seeded = await ledger.commitTransaction({
      transaction: {
        schemaVersion: 1,
        transactionId: "tx-evidence",
        phase: "commit",
        ts: TS,
        author: ACTOR,
        baseRevisions: [],
        canonicalization: "canonical-json.v1",
        eventId: "ev-evidence",
        changes: records.map((record, index) => ({
          path: paths[index] as string,
          operation: "create" as const,
          newByteHash: sha256Hex(bytes(record)),
          newCanonicalHash: revisionHash(record),
        })),
      },
      event: {
        schemaVersion: 1,
        id: "ev-evidence",
        ts: TS,
        type: "derivation",
        activity: { kind: "verification", instrument: "fixture", capabilityVersion: "1" },
        used: [],
        generated: [{ kind: "evidence-link", id: "EL-0001" }],
        agent: ACTOR,
        outcome: "success",
      },
      contents: Object.fromEntries(records.map((record, index) => [paths[index], bytes(record)])),
    });
    assert.equal(seeded.accepted, true, seeded.problems.join("; "));
    const before = LibraryCatalog.open(root);
    await ledger.reindex();
    const indexedBefore = ledger.indexedEntities();
    const history = await ledger.checks({ kind: "evidence-link", id: "EL-0001" });
    assert.deepEqual(history, [check]);
    const request = {
      root,
      kind: "merge" as const,
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0002"],
      reason: "wrong equivalence",
      actor: ACTOR,
      ts: TS,
    };
    const merge = await recordIdentityDecision(request);
    assert.equal(merge.accepted, true);
    for (const phase of ["merge", "split"] as const) {
      if (phase === "split") {
        const split = await recordIdentityDecision({
          ...request,
          kind: "split",
          reason: "restore the distinct works",
          note: `reverses ${merge.eventId}`,
          // Decision order is commit order, not the declared timestamp.
          ts: "2026-10-16T12:00:00.000Z",
        });
        assert.equal(split.accepted, true);
      }
      const catalog = LibraryCatalog.open(root);
      assert.equal(catalog.currentSourceId("S-0001"), "S-0001");
      assert.equal(catalog.currentSourceId("S-0002"), phase === "merge" ? "S-0001" : "S-0002");
      assert.deepEqual(catalog.state.sources, before.state.sources);
      assert.deepEqual(catalog.state.versions, before.state.versions);
      assert.deepEqual(catalog.versionsOf("S-0001"), before.versionsOf("S-0001"));
      assert.deepEqual(catalog.versionsOf("S-0002"), before.versionsOf("S-0002"));
      await ledger.reindex();
      for (const entity of indexedBefore) {
        assert.deepEqual(ledger.indexedEntity(entity.path), entity, `${phase}: ${entity.path}`);
      }
      assert.deepEqual(await ledger.impact("S-0002"), {
        affectedClaims: ["C-0001"],
        affectedArtifacts: [],
        affectedQuestions: ["Q-0001"],
      });
      assert.deepEqual(await catalog.affectedCurrentUses("S-0002"), {
        versionIds: ["V-0002", "V-0003"],
        edgeIds: [],
        mentionIds: [],
        evidenceLinkIds: ["EL-0001"],
        affectedClaims: ["C-0001"],
        affectedArtifacts: [],
        affectedQuestions: ["Q-0001"],
      });
      assert.deepEqual(await ledger.impact("S-0001"), {
        affectedClaims: [],
        affectedArtifacts: [],
        affectedQuestions: [],
      });
      assert.deepEqual(await ledger.checks({ kind: "evidence-link", id: "EL-0001" }), history);
      assert.deepEqual(
        await ledger.checks({ kind: "evidence-link", id: "EL-0001" }, sha256Hex(bytes(link))),
        history,
      );
      assert.deepEqual(await ledger.checks({ kind: "source", id: "S-0002" }), [sourceCheck]);
      assert.deepEqual(await ledger.checks({ kind: "source", id: "S-0001" }), []);
      // No ledger content-query API exists for EvidenceLinks or Assets. Indexed hashes
      // above prove all admitted bytes unchanged; these reads prove the bindings readable.
      assert.deepEqual(JSON.parse(fileBytes("evidence-links", "EL-0001.json")), link);
      assert.equal(
        JSON.parse(fileBytes("library", "assets", "A-0001.json")).byteHash,
        locator.assetId,
      );
    }
    const watermark = ledger.watermark();
    const replay = await recordIdentityDecision(request);
    assert.equal(replay.eventId, merge.eventId);
    assert.equal(replay.replay, true);
    assert.deepEqual(ledger.watermark(), watermark);
    assert.equal(LibraryCatalog.open(root).currentSourceId("S-0002"), "S-0002");
    assert.deepEqual((await ledger.check()).drift, []);
  });

  it("rejects malformed decisions without changing canonical counts or the ledger watermark", async () => {
    await admit("I-0001", entry("a", "10.1000/a", "The first work"));
    await admit("I-0002", entry("b", "10.1000/b", "The second work"));
    const request: IdentityRequest = {
      root,
      kind: "merge",
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0002"],
      reason: "explicit decision",
      actor: ACTOR,
      ts: TS,
    };
    const before = LibraryCatalog.open(root).snapshot();
    const ledger = new FileLedger(root);
    const watermark = ledger.watermark();
    for (const changes of [
      { kind: "fold" },
      { reason: " " },
      { reason: null },
      { actor: null },
      { actor: { id: "" } },
      { ts: "invalid" },
      { otherSourceIds: null },
      { otherSourceIds: [] },
      { otherSourceIds: ["S-0001"] },
      { otherSourceIds: ["S-0002", "S-0002"] },
      { otherSourceIds: ["S-9999"] },
      { subjectSourceId: "S-9999" },
    ]) {
      const rejected = await recordIdentityDecision({ ...request, ...changes } as IdentityRequest);
      assert.equal(rejected.accepted, false, JSON.stringify(changes));
      assert.equal(rejected.replay, false);
      assert.ok(rejected.problems.length > 0);
      assert.equal(rejected.eventId, undefined);
      assert.equal(LibraryCatalog.open(root).snapshot(), before);
      assert.deepEqual(ledger.watermark(), watermark);
    }
    const accepted = await recordIdentityDecision(request);
    assert.equal(accepted.eventId, "ID-0001", "rejections do not consume an event id");
    assert.equal(accepted.accepted, true);
  });

  it("keeps history and bindings while the mapping is applied and reversed", async () => {
    await admit("I-0001", entry("a", "10.1000/a", "The first work"));
    await admit("I-0002", entry("b", "10.1000/b", "The second work"));
    const references = ingestExtractedReferences(
      JSON.stringify({
        references: [{ position: 0, rawText: "Doe (2015).", doi: "10.1000/b" }],
      }),
    );
    await admitReferences({
      root,
      importId: "I-0003",
      format: "extracted-references",
      adapterVersion: references.adapterVersion,
      payloadHash: references.payloadHash,
      entries: references.entries,
      state: loadLibraryState(root),
      citingVersionId: "V-0001",
      locatorOf: () => ({
        assetId: `sha256:${"a".repeat(64)}`,
        selectors: [
          {
            type: "FragmentSelector" as const,
            conformsTo: FRAGMENT_SPEC.pdf,
            value: "page=2&viewrect=0,0,5,5",
          },
        ],
      }),
      actor: ACTOR,
      ts: TS,
    });

    const sourceBytesA = fileBytes("library", "sources", "S-0001.json");
    const sourceBytesB = fileBytes("library", "sources", "S-0002.json");
    const edgeBytes = fileBytes("library", "edges", "E-0001.json");

    const merge = await recordIdentityDecision({
      root,
      kind: "merge",
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0002"],
      reason: "the two records looked like one work",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(merge.accepted, true, JSON.stringify(merge.problems));
    assert.equal(merge.eventId, "ID-0001");

    const merged = LibraryCatalog.open(root);
    assert.equal(merged.currentSourceId("S-0002"), "S-0001");
    assert.equal(merged.currentSourceId("S-0001"), "S-0001");
    assert.deepEqual(merged.incomingCitations("S-0001"), []);
    assert.deepEqual(
      merged.incomingCitations("S-0002").map((view) => view.edge.id),
      ["E-0001"],
    );
    assert.deepEqual(
      merged.outgoingCitations("V-0001").map((view) => view.citedSourceId),
      ["S-0002"],
    );
    // Nothing was rewritten: the decisions are records, not edits.
    assert.equal(fileBytes("library", "sources", "S-0001.json"), sourceBytesA);
    assert.equal(fileBytes("library", "sources", "S-0002.json"), sourceBytesB);
    assert.equal(fileBytes("library", "edges", "E-0001.json"), edgeBytes);
    assert.deepEqual(merged.affectedBySupersededId("S-0002"), {
      versionIds: ["V-0002"],
      edgeIds: ["E-0001"],
      mentionIds: [],
    });
    assert.deepEqual(
      merged.state.identityEvents.map((event) => event.kind),
      ["merge"],
    );

    const split = await recordIdentityDecision({
      root,
      kind: "split",
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0002"],
      reason: "the merge was wrong: two different works",
      note: "reverses ID-0001",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(split.accepted, true, JSON.stringify(split.problems));
    assert.equal(split.eventId, "ID-0002");

    const splitCatalog = LibraryCatalog.open(root);
    assert.equal(splitCatalog.currentSourceId("S-0002"), "S-0002");
    assert.equal(splitCatalog.currentSourceId("S-0001"), "S-0001");
    assert.deepEqual(
      splitCatalog.state.identityEvents.map((event) => [event.id, event.kind]),
      [
        ["ID-0001", "merge"],
        ["ID-0002", "split"],
      ],
    );
    assert.deepEqual(
      splitCatalog.identityHistory("S-0002").map((event) => event.id),
      ["ID-0001", "ID-0002"],
    );
    assert.equal(fileBytes("library", "sources", "S-0002.json"), sourceBytesB);
    // The edge still points where it was recorded.
    assert.equal(splitCatalog.state.edges[0]?.citedSourceId, "S-0002");
    assert.deepEqual(
      splitCatalog.incomingCitations("S-0002").map((view) => view.edge.id),
      ["E-0001"],
    );
    assert.deepEqual((await new FileLedger(root).check()).drift, []);
  });

  it("restores every named original id in a multi-destination split, without choosing one", async () => {
    await admit("I-0001", entry("a", "10.1000/a", "The first work"));
    await admit("I-0002", entry("b", "10.1000/b", "The second work"));
    await admit("I-0003", entry("c", "10.1000/c", "The third work"));
    const before = LibraryCatalog.open(root).state.sources;
    const request = {
      root,
      kind: "merge" as const,
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0003", "S-0002"],
      reason: "one apparent work",
      actor: ACTOR,
      ts: TS,
    };
    const merge = await recordIdentityDecision(request);
    assert.equal(merge.accepted, true);
    const merged = LibraryCatalog.open(root);
    assert.deepEqual(
      before.map((source) => merged.currentSourceId(source.id)),
      ["S-0001", "S-0001", "S-0001"],
    );
    const watermark = new FileLedger(root).watermark();
    const replay = await recordIdentityDecision({
      ...request,
      otherSourceIds: ["S-0002", "S-0003"],
    });
    assert.equal(replay.replay, true);
    assert.equal(replay.eventId, merge.eventId);
    assert.deepEqual(new FileLedger(root).watermark(), watermark);
    const split = await recordIdentityDecision({
      ...request,
      kind: "split",
      reason: "three distinct works",
    });
    assert.equal(split.accepted, true);
    const catalog = LibraryCatalog.open(root);
    for (const source of before) assert.equal(catalog.currentSourceId(source.id), source.id);
    assert.deepEqual(catalog.state.sources, before);
    assert.deepEqual(catalog.state.identityEvents[1]?.mapping, [
      { from: "S-0001", to: ["S-0001", "S-0003", "S-0002"] },
    ]);
    assert.equal(catalog.state.identityEvents[0]?.baseRevisions.length, 3);
    assert.deepEqual(catalog.state.identityEvents[0]?.actor, ACTOR);
    assert.equal(catalog.state.identityEvents[0]?.reason, request.reason);
  });

  it("refuses a decision it cannot ground and writes nothing", async () => {
    await admit("I-0001", entry("a", "10.1000/a", "The first work"));
    const before = LibraryCatalog.open(root).snapshot();

    const rejected = await recordIdentityDecision({
      root,
      kind: "merge",
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0009"],
      reason: "unknown source",
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(rejected.accepted, false);
    assert.match(rejected.problems[0] ?? "", /S-0009 does not exist/);
    assert.equal(LibraryCatalog.open(root).snapshot(), before);
  });

  it("replays the same decision without recording a second event", async () => {
    await admit("I-0001", entry("a", "10.1000/a", "The first work"));
    await admit("I-0002", entry("b", "10.1000/b", "The second work"));
    const request = {
      root,
      kind: "merge" as const,
      subjectSourceId: "S-0001",
      otherSourceIds: ["S-0002"],
      reason: "same decision",
      actor: ACTOR,
      ts: TS,
    };
    const first = await recordIdentityDecision(request);
    assert.equal(first.replay, false);
    const second = await recordIdentityDecision(request);
    assert.equal(second.replay, true);
    assert.equal(second.eventId, first.eventId);
    assert.equal(second.transactionId, first.transactionId);
    assert.equal(LibraryCatalog.open(root).state.identityEvents.length, 1);
  });
});
