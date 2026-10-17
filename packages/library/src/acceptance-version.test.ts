/**
 * Acceptance cases 11 and 14 of ARCHITECTURE.md §22.2.3.
 *
 * Case 11: preprint, publication and correction stay separate version records
 * joined by explicit relations, each able to pin the exact bytes it was read
 * from. Case 14: two independent libraries may hold the same work, and comparing
 * them is presentation only — no merge, no cross-library write.
 */

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FileLedger, sha256Hex } from "@gentle-science/ledger";
import { admitImport } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { federatedEquivalence, LibraryCatalog, loadLibraryState } from "./catalog.js";
import { attachVersion } from "./versions.js";

const ACTOR = { id: "agent-1" };
const TS = "2026-10-17T12:00:00.000Z";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gentle-versions-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function admitWork(target: string, importId: string, doi: string): Promise<void> {
  const ingested = ingestBibtex(
    `@article{paper,\n  title = {A Hybrid Finite Element Formulation},\n  doi = {${doi}},\n  author = {Jeon, H. M.},\n  year = 2015\n}\n`,
  );
  const outcome = await admitImport({
    root: target,
    importId,
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(target),
    actor: ACTOR,
    ts: TS,
  });
  assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
}

describe("case 11: preprint, publication and correction", () => {
  it("keeps explicit versions with their own assets and never moves evidence", async () => {
    await admitWork(root, "I-0001", "10.1000/paper");
    const catalog = LibraryCatalog.open(root);
    assert.equal(catalog.versionsOf("S-0001").length, 1);

    const preprint = await attachVersion({
      root,
      sourceId: "S-0001",
      versionKind: "preprint",
      title: "A hybrid FE formulation (preprint)",
      issued: "2014",
      relations: [{ kind: "preprint-of", targetVersionId: "V-0001" }],
      asset: {
        mediaType: "application/pdf",
        byteHash: sha256Hex("preprint bytes"),
        bytes: 14,
        retrievedFrom: "https://example.org/preprint.pdf",
      },
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(preprint.accepted, true, JSON.stringify(preprint.problems));
    assert.equal(preprint.versionId, "V-0002");
    assert.equal(preprint.assetId, "A-0001");

    const correction = await attachVersion({
      root,
      sourceId: "S-0001",
      versionKind: "correction",
      issued: "2016",
      relations: [{ kind: "corrects", targetVersionId: "V-0001" }],
      asset: { mediaType: "application/pdf", byteHash: sha256Hex("correction bytes") },
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(correction.accepted, true, JSON.stringify(correction.problems));

    const after = LibraryCatalog.open(root);
    const versions = after.versionsOf("S-0001");
    assert.deepEqual(
      versions.map((version) => [version.id, version.versionKind, version.assetIds]),
      [
        ["V-0001", "publication", []],
        ["V-0002", "preprint", ["A-0001"]],
        ["V-0003", "correction", ["A-0002"]],
      ],
    );
    assert.deepEqual(versions[1]?.relations, [{ kind: "preprint-of", targetVersionId: "V-0001" }]);
    assert.deepEqual(versions[2]?.relations, [{ kind: "corrects", targetVersionId: "V-0001" }]);
    const assetIds = after.state.versions.flatMap((version) => version.assetIds);
    assert.equal(assetIds.length, 2);
    const hashes = assetIds.map((assetId) => {
      const file = readFileSync(join(root, "library", "assets", `${assetId}.json`), "utf8");
      return (JSON.parse(file) as { byteHash: string }).byteHash;
    });
    assert.deepEqual(hashes, [sha256Hex("preprint bytes"), sha256Hex("correction bytes")]);
    assert.deepEqual((await new FileLedger(root).check()).drift, []);
  });

  it("refuses a relation to a version of a different work and writes nothing", async () => {
    await admitWork(root, "I-0001", "10.1000/paper");
    const other = ingestBibtex(
      "@article{other,\n  title = {Another Work},\n  doi = {10.1000/other},\n  author = {Lee, Y.},\n  year = 2016\n}\n",
    );
    await admitImport({
      root,
      importId: "I-0002",
      format: "bibtex",
      adapterVersion: other.adapterVersion,
      payloadHash: other.payloadHash,
      entries: other.entries,
      state: loadLibraryState(root),
      actor: ACTOR,
      ts: TS,
    });
    const before = LibraryCatalog.open(root).versionsOf("S-0001").length;

    const rejected = await attachVersion({
      root,
      sourceId: "S-0001",
      versionKind: "preprint",
      relations: [{ kind: "preprint-of", targetVersionId: "V-0002" }],
      actor: ACTOR,
      ts: TS,
    });

    assert.equal(rejected.accepted, false);
    assert.match(rejected.problems[0] ?? "", /belongs to S-0002/);
    assert.equal(LibraryCatalog.open(root).versionsOf("S-0001").length, before);
  });

  it("replays an identical attachment without adding another version", async () => {
    await admitWork(root, "I-0001", "10.1000/paper");
    const request = {
      root,
      sourceId: "S-0001",
      versionKind: "preprint" as const,
      issued: "2014",
      relations: [{ kind: "preprint-of" as const, targetVersionId: "V-0001" }],
      actor: ACTOR,
      ts: TS,
    };
    const first = await attachVersion(request);
    assert.equal(first.replay, false);
    const second = await attachVersion(request);
    assert.equal(second.replay, true);
    assert.equal(LibraryCatalog.open(root).versionsOf("S-0001").length, 2);
  });
});

describe("case 14: the same work in two independent libraries", () => {
  it("shows the equivalence as presentation and writes into neither library", async () => {
    const left = mkdtempSync(join(tmpdir(), "gentle-left-"));
    const right = mkdtempSync(join(tmpdir(), "gentle-right-"));
    try {
      await admitWork(left, "I-0001", "10.1000/abc");
      await admitWork(right, "I-0001", "https://doi.org/10.1000/ABC");
      await admitWork(right, "I-0002", "10.1000/only-right");

      const beforeLeft = LibraryCatalog.open(left).snapshot();
      const beforeRight = LibraryCatalog.open(right).snapshot();
      const filesLeft = readdirSync(join(left, "library", "sources")).length;
      const filesRight = readdirSync(join(right, "library", "sources")).length;

      const equivalences = federatedEquivalence(
        LibraryCatalog.open(left),
        LibraryCatalog.open(right),
      );

      assert.deepEqual(equivalences, [
        {
          leftSourceId: "S-0001",
          rightSourceId: "S-0001",
          evidence: [{ scheme: "doi", value: "10.1000/abc" }],
        },
      ]);
      assert.equal(LibraryCatalog.open(left).snapshot(), beforeLeft);
      assert.equal(LibraryCatalog.open(right).snapshot(), beforeRight);
      assert.equal(readdirSync(join(left, "library", "sources")).length, filesLeft);
      assert.equal(readdirSync(join(right, "library", "sources")).length, filesRight);
      assert.deepEqual((await new FileLedger(left).check()).drift, []);
      assert.deepEqual((await new FileLedger(right).check()).drift, []);
    } finally {
      rmSync(left, { recursive: true, force: true });
      rmSync(right, { recursive: true, force: true });
    }
  });
});
