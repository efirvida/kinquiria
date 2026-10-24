import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { validateLocator } from "@gentle-science/core";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  readAsset,
  storeAsset,
} from "@gentle-science/library";
import { retrieveFromLibrary } from "./index.js";

const TS = "2026-10-24T12:00:00.000Z";
const jats = (title: string, body: string) =>
  Buffer.from(
    `<?xml version="1.0"?><article><front><article-meta><title-group><article-title>${title}</article-title></title-group></article-meta></front><body><sec><title>Intro</title><p>${body}</p></sec></body></article>`,
  );

let library: string;
beforeEach(async () => {
  library = mkdtempSync(join(tmpdir(), "retrieve-tool-"));
  const ingested = ingestBibtex(
    "@article{a,\n title = {Meshes},\n doi = {10.1000/a},\n author = {Lovelace, A.},\n year = 2015\n}\n@article{b,\n title = {Spectral methods},\n doi = {10.1000/b},\n author = {Trefethen, L.},\n year = 2016\n}\n@article{c,\n title = {No full text},\n doi = {10.1000/c},\n author = {Noether, E.},\n year = 2017\n}\n",
  );
  const out = await admitImport({
    root: library,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(library),
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(out.accepted, true);
  for (const [sourceId, bytes] of [
    ["S-0001", jats("Meshes", "Adaptive refinement reduces error near singularities.")],
    ["S-0002", jats("Spectral", "Global basis functions converge exponentially.")],
  ] as const) {
    const stored = storeAsset(library, bytes);
    const done = await attachFullText({
      root: library,
      sourceId,
      versionKind: "publication",
      acquired: {
        byteHash: stored.byteHash,
        mediaType: ASSET_MEDIA_TYPE.jats,
        bytes: stored.bytes,
        retrievedAt: TS,
      },
      actor: { id: "a" },
      ts: TS,
    });
    assert.equal(done.accepted, true, JSON.stringify(done.problems));
  }
});
afterEach(() => rmSync(library, { recursive: true, force: true }));

const ask = (query: string, extra: Record<string, unknown> = {}) =>
  retrieveFromLibrary({ workspace: library, libraryRoot: ".", query, ...extra } as never);

describe("retrieveFromLibrary", () => {
  it("returns hits from the stored full texts, each naming its source and a valid locator into the stored text asset", async () => {
    const result = await ask("adaptive refinement");
    assert.equal(result.status, "ok");
    const hit = result.hits[0];
    assert.equal(hit?.sourceId, "S-0001");
    assert.deepEqual(validateLocator(hit?.locator), []);
    const textAsset = loadCatalogState(library).state.assets.find(
      (a) => a.mediaType === ASSET_MEDIA_TYPE.text && a.byteHash === hit?.textAssetId,
    );
    assert.ok(textAsset, "the hit's text asset is in the library");
    assert.ok(hit);
    const [start, end] = (hit.locator.selectors[0] as { value: string }).value
      .replace("char=", "")
      .split(",")
      .map(Number);
    assert.equal(
      readAsset(library, textAsset?.byteHash as string)
        .toString("utf8")
        .slice(start, end),
      hit?.text,
    );
  });

  it("says no_evidence, never an invented answer, and lists the sources that have no text", async () => {
    const result = await ask("quantum chromodynamics");
    assert.equal(result.status, "no_evidence");
    assert.deepEqual(result.degraded, [{ reason: "no extracted text", sourceIds: ["S-0003"] }]);
  });

  it("restricts to chosen sources", async () => {
    const result = await ask("basis functions", { sourceIds: ["S-0001"] });
    assert.equal(result.status, "no_evidence");
    assert.equal(
      (await ask("basis functions", { sourceIds: ["S-0002"] })).hits[0]?.sourceId,
      "S-0002",
    );
  });

  it("is read-only and refuses a library outside the workspace", async () => {
    const before = JSON.stringify(loadCatalogState(library).state);
    await ask("mesh");
    assert.equal(JSON.stringify(loadCatalogState(library).state), before);
    await assert.rejects(
      retrieveFromLibrary({ workspace: library, libraryRoot: "..", query: "x" }),
      /inside caller workspace/,
    );
  });

  it("rejects an empty query", async () => {
    await assert.rejects(ask("   "), /query is required/);
  });
});
