import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { admitImport } from "./admission.js";
import { readAsset, sha256Bytes, storeAsset } from "./assets.js";
import { ingestBibtex } from "./bibtex.js";
import { LibraryCatalog, loadCatalogState, loadLibraryState } from "./catalog.js";
import {
  ASSET_MEDIA_TYPE,
  attachFullText,
  extractText,
  openRetrievalIndex,
  registerTextExtractor,
  retrieveFromIndex,
  syncRetrievalIndex,
  validateAssetRecord,
} from "./index.js";

const ACTOR = { id: "agent-1" };
const TS = "2026-10-24T12:00:00.000Z";
const JATS = Buffer.from(
  '<?xml version="1.0"?><article><front><article-meta><title-group><article-title>Meshes</article-title></title-group><abstract><p>We study meshes.</p></abstract></article-meta></front><body><sec><title>Intro</title><p>Adaptive refinement reduces error.</p></sec></body></article>',
);
const PDF = Buffer.from("%PDF-1.7\nbody\n%%EOF\n");

let root: string;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "attach-fulltext-"));
  const ingested = ingestBibtex(
    "@article{p,\n  title = {Meshes},\n  doi = {10.1000/paper},\n  author = {Lovelace, A.},\n  year = 2015\n}\n",
  );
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
  assert.equal(outcome.accepted, true);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const acquired = (bytes: Buffer, mediaType: string) => {
  const stored = storeAsset(root, bytes);
  return {
    byteHash: stored.byteHash,
    mediaType: mediaType as never,
    bytes: stored.bytes,
    retrievedFrom: "https://oa.example.org/p",
    retrievedAt: TS,
  };
};

describe("attachFullText", () => {
  it("attaches the original and its extracted text as two assets of one new version, the text pointing at the original", async () => {
    const original = acquired(JATS, ASSET_MEDIA_TYPE.jats);
    const outcome = await attachFullText({
      root,
      sourceId: "S-0001",
      versionKind: "publication",
      acquired: original,
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
    assert.equal(outcome.text.status, "extracted");
    const { state } = loadCatalogState(root);
    const assets = state.assets.filter((a) => a.sourceVersionId === outcome.versionId);
    assert.deepEqual(
      assets.map((a) => a.mediaType),
      [ASSET_MEDIA_TYPE.jats, ASSET_MEDIA_TYPE.text],
    );
    const text = assets[1];
    assert.equal(text?.derivedFrom, original.byteHash);
    assert.equal(text?.extractor, "jats-text@2");
    assert.match(
      readAsset(root, text?.byteHash as string).toString("utf8"),
      /Adaptive refinement reduces error/,
    );
    assert.deepEqual(validateAssetRecord(text), []);
  });

  it("keeps the original and says not_extracted, with the reason, when no extractor reads it", async () => {
    const outcome = await attachFullText({
      root,
      sourceId: "S-0001",
      versionKind: "preprint",
      acquired: acquired(PDF, ASSET_MEDIA_TYPE.pdf),
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(outcome.accepted, true);
    assert.equal(outcome.text.status, "not_extracted");
    assert.match((outcome.text as { reason: string }).reason, /no extractor for application\/pdf/);
    const { state } = loadCatalogState(root);
    assert.equal(state.assets.filter((a) => a.sourceVersionId === outcome.versionId).length, 1);
  });

  it("refuses bytes that are not stored or no longer match their hash, and writes nothing", async () => {
    const ghost = {
      byteHash: sha256Bytes(Buffer.from("never stored")),
      mediaType: ASSET_MEDIA_TYPE.pdf,
      retrievedAt: TS,
    };
    const outcome = await attachFullText({
      root,
      sourceId: "S-0001",
      versionKind: "preprint",
      acquired: ghost,
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(outcome.accepted, false);
    assert.match(outcome.problems.join(" "), /not stored/);
    assert.equal(loadCatalogState(root).state.versions.length, 1);
  });

  it("the extracted text feeds retrieval, whose hit locator names the stored text asset", async () => {
    const outcome = await attachFullText({
      root,
      sourceId: "S-0001",
      versionKind: "publication",
      acquired: acquired(JATS, ASSET_MEDIA_TYPE.jats),
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(outcome.text.status, "extracted");
    const index = await openRetrievalIndex(join(root, "index.sqlite"));
    syncRetrievalIndex(index, [{ sourceId: "S-0001", extracted: outcome.text as never }]);
    const { hits } = await retrieveFromIndex(index, { queries: ["adaptive refinement"] });
    index.close();
    const hit = hits[0];
    const textAsset = loadCatalogState(root).state.assets.find(
      (a) => a.mediaType === ASSET_MEDIA_TYPE.text,
    );
    assert.equal(hit?.textAssetId, textAsset?.byteHash);
    assert.ok(hit);
    const [start, end] = (hit.locator.selectors[0] as { value: string }).value
      .replace("char=", "")
      .split(",")
      .map(Number);
    assert.equal(
      readAsset(root, textAsset?.byteHash as string)
        .toString("utf8")
        .slice(start, end),
      hit?.text,
    );
  });

  it("attaching the same acquisition twice is a replay, not a second version", async () => {
    const original = acquired(JATS, ASSET_MEDIA_TYPE.jats);
    const first = await attachFullText({
      root,
      sourceId: "S-0001",
      versionKind: "publication",
      acquired: original,
      actor: ACTOR,
      ts: TS,
    });
    const second = await attachFullText({
      root,
      sourceId: "S-0001",
      versionKind: "publication",
      acquired: original,
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(second.replay, true, JSON.stringify(second));
    assert.equal(LibraryCatalog.open(root).versionsOf("S-0001").length, 2);
    assert.equal(first.versionId, "V-0002");
    assert.ok(readFileSync(join(root, "library/versions/V-0002.json"), "utf8").includes("A-0001"));
  });

  it("uses an asynchronous extractor for a format, and the registry hands back what it replaced", async () => {
    const restore = registerTextExtractor(ASSET_MEDIA_TYPE.pdf, {
      id: "fake-pdf@1",
      extract: async () => ({
        text: "page one text",
        blocks: [{ kind: "page", section: "page 1", text: "page one text", start: 0, end: 13 }],
      }),
    });
    try {
      const outcome = await attachFullText({
        root,
        sourceId: "S-0001",
        versionKind: "preprint",
        acquired: acquired(PDF, ASSET_MEDIA_TYPE.pdf),
        actor: ACTOR,
        ts: TS,
      });
      assert.equal(outcome.text.status, "extracted");
      assert.equal((outcome.text as { extractor: string }).extractor, "fake-pdf@1");
    } finally {
      restore();
    }
    const after = await attachFullText({
      root,
      sourceId: "S-0001",
      versionKind: "other",
      acquired: acquired(Buffer.from("%PDF-1.7\nother\n"), ASSET_MEDIA_TYPE.pdf),
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(after.text.status, "not_extracted");
  });

  it("a synchronous caller is told, not misled, when only an asynchronous extractor exists", () => {
    const restore = registerTextExtractor(ASSET_MEDIA_TYPE.pdf, {
      id: "slow@1",
      extract: async () => ({ reason: "n/a" }),
    });
    try {
      const result = extractText(ASSET_MEDIA_TYPE.pdf, PDF);
      assert.equal(result.status, "not_extracted");
      assert.match((result as { reason: string }).reason, /asynchronous/);
    } finally {
      restore();
    }
  });
});

describe("attachFullText companions (#155)", () => {
  it("keeps a companion form of the same article (the PDF beside the XML) as another asset of the same version", async () => {
    const result = await attachFullText({
      root,
      sourceId: loadCatalogState(root).state.sources[0]?.id as string,
      versionKind: "publication",
      acquired: acquired(JATS, ASSET_MEDIA_TYPE.jats),
      companions: [acquired(PDF, ASSET_MEDIA_TYPE.pdf)],
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(result.accepted, true, JSON.stringify(result.problems));
    const { state } = loadCatalogState(root);
    const version = state.versions.find((v) => v.id === result.versionId);
    const types = state.assets
      .filter((a) => version?.assetIds.includes(a.id))
      .map((a) => a.mediaType)
      .sort();
    assert.deepEqual(
      types,
      [ASSET_MEDIA_TYPE.jats, ASSET_MEDIA_TYPE.pdf, ASSET_MEDIA_TYPE.text].sort(),
    );
    const pdf = state.assets.find((a) => a.mediaType === ASSET_MEDIA_TYPE.pdf);
    assert.equal(pdf?.derivedFrom, undefined, "a companion is another original, not derived");
    assert.equal(pdf?.retrievedFrom, "https://oa.example.org/p");
  });
});
