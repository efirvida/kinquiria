/** Excluding a source and discarding a waiting document at the record level (ADR-0058). */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { admitImport } from "./admission.js";
import { sha256Bytes, storeAsset } from "./assets.js";
import { ingestBibtex } from "./bibtex.js";
import { LibraryCatalog, loadLibraryState } from "./catalog.js";
import {
  exclusionsInForce,
  foldExclusions,
  hiddenSourceIds,
  nextExclusionId,
  recordExclusion,
  validateExclusionRecord,
} from "./exclusions.js";
import {
  discardInboxDocument,
  inboxRecord,
  inboxRecords,
  recordExcludedDocument,
  recordInboxDocuments,
} from "./import-inbox.js";

const ACTOR = { id: "human:test" };
const TS = "2026-11-02T10:00:00.000Z";

describe("exclusions", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "lib-excl-"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const admit = async () => {
    const entry = (key: string, doi: string, title: string) =>
      `@article{${key},\n  title = {${title}},\n  doi = {${doi}},\n  author = {Doe, J.}\n}\n`;
    const bib = entry("a", "10.1000/a", "First") + entry("b", "10.1000/b", "Second");
    const ingested = ingestBibtex(bib);
    const outcome = await admitImport({
      root,
      importId: "I-0001",
      format: "bibtex",
      adapterVersion: ingested.adapterVersion,
      payloadHash: ingested.payloadHash,
      entries: ingested.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
  };

  it("an excluded source and what belongs to it leave the loaded state; a restore brings the same ids back", async () => {
    await admit();
    assert.equal(LibraryCatalog.open(root).state.sources.length, 2);
    assert.equal(nextExclusionId(root), "EX-0001");
    const out = await recordExclusion(root, {
      sourceId: "S-0001",
      op: "exclude",
      actor: ACTOR,
      ts: TS,
      reason: " why ",
    });
    assert.equal(out.accepted, true, out.problems.join("; "));
    const state = LibraryCatalog.open(root).state;
    assert.deepEqual(
      state.sources.map((s) => s.id),
      ["S-0002"],
    );
    assert.ok(state.versions.every((v) => v.sourceId === "S-0002"));
    assert.deepEqual([...hiddenSourceIds(state.exclusions)], ["S-0001"]);
    assert.equal(state.exclusions[0]?.reason, "why");
    // Admission no longer sees the identifier: the same DOI is a new record, with a new id.
    assert.equal(loadLibraryState(root).sources.length, 1);
    const back = await recordExclusion(root, {
      sourceId: "S-0001",
      op: "restore",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(back.exclusionId, "EX-0002");
    assert.deepEqual(
      LibraryCatalog.open(root).state.sources.map((s) => s.id),
      ["S-0001", "S-0002"],
    );
    assert.equal(
      exclusionsInForce(LibraryCatalog.open(root).state.exclusions).get("S-0001")?.op,
      "restore",
    );
  });

  it("a deleted source stays hidden, and an unchanged state is returned as it is", async () => {
    await admit();
    const before = LibraryCatalog.open(root).state;
    assert.equal(foldExclusions(before, []), before);
    await recordExclusion(root, { sourceId: "S-0002", op: "exclude", actor: ACTOR, ts: TS });
    await recordExclusion(root, { sourceId: "S-0002", op: "delete", actor: ACTOR, ts: TS });
    assert.deepEqual(
      LibraryCatalog.open(root).state.sources.map((s) => s.id),
      ["S-0001"],
    );
    assert.ok(
      existsSync(join(root, "library", "sources", "S-0002.json")),
      "the record stays on disk",
    );
  });

  it("refuses a record without a person and rejects malformed ones", async () => {
    assert.equal(
      (await recordExclusion(root, { sourceId: "S-1", op: "exclude", actor: { id: " " }, ts: TS }))
        .accepted,
      false,
    );
    assert.ok(
      validateExclusionRecord({
        recordVersion: 1,
        id: "EX-0001",
        sourceId: "S-1",
        op: "bogus",
        actor: { id: "x" },
        ts: TS,
      }).length > 0,
    );
  });
});

describe("the documents to review: discard", () => {
  let workspace: string;
  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), "inbox-discard-"));
  });
  afterEach(() => rmSync(workspace, { recursive: true, force: true }));

  const excluded = (n: number, bytes?: Uint8Array) =>
    recordExcludedDocument(workspace, {
      format: bytes === undefined ? "csl-json" : "pdf",
      source: "lib:S-0001",
      libraryId: "lib",
      fields: { title: "T", doi: "10.1/a" },
      excludedFrom: {
        libraryId: "lib",
        sourceId: "S-0001",
        exclusionId: `EX-000${n}`,
        by: "human:test",
        ts: TS,
      },
      ...(bytes === undefined ? {} : { bytes }),
    });

  it("an excluded document keeps what the source said and where it left", () => {
    const doc = excluded(1);
    assert.equal(doc.id, "D-0001");
    assert.equal(inboxRecord(workspace, doc.id)?.document.excludedFrom?.exclusionId, "EX-0001");
    assert.equal(doc.outcome, "identified");
  });

  it("a discarded document stops being listed, its id is never given again, and shared bytes are kept", () => {
    const bytes = new TextEncoder().encode("%PDF-1.4 shared");
    const a = excluded(1, bytes);
    const b = excluded(2, bytes);
    assert.equal(a.asset?.byteHash, sha256Bytes(bytes));
    assert.equal(a.asset?.byteHash, b.asset?.byteHash);
    const first = discardInboxDocument(workspace, a.id, "human:test", TS);
    assert.deepEqual(first, { removed: true, bytesDeleted: false });
    assert.deepEqual(
      inboxRecords(workspace).map((r) => r.document.id),
      [b.id],
    );
    const last = discardInboxDocument(workspace, b.id, "human:test", TS);
    assert.deepEqual(last, { removed: true, bytesDeleted: true });
    assert.equal(discardInboxDocument(workspace, b.id, "human:test", TS).removed, false);
    assert.equal(excluded(3).id, "D-0003");
    // Storing the same bytes again after the delete is a fresh file.
    assert.equal(storeAsset(layoutPath(workspace, "imports"), bytes).created, true);
    void recordInboxDocuments;
  });
});
