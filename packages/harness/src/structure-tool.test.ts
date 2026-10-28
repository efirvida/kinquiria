import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  storeAsset,
} from "@gentle-science/library";
import { extractStructure } from "./index.js";

const TEI = readFileSync(
  new URL("../../library/src/grobid-fulltext.fixture.tei.xml", import.meta.url),
  "utf8",
);
const PDF = Buffer.from("%PDF-1.7\nbody\n%%EOF\n");
const TS = "2026-10-25T12:00:00.000Z";
let workspace: string;
const root = () => join(workspace, "lib");

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "structure-"));
  const ingested = ingestBibtex(
    "@article{p,\n  title = {Meshes},\n  doi = {10.1000/p},\n  author = {Lovelace, A.},\n  year = 2015\n}\n",
  );
  await admitImport({
    root: root(),
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root()),
    actor: { id: "t" },
    ts: TS,
  });
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

const withPdf = async () => {
  const stored = storeAsset(root(), PDF);
  const out = await attachFullText({
    root: root(),
    sourceId: "S-0001",
    versionKind: "publication",
    acquired: { byteHash: stored.byteHash, mediaType: ASSET_MEDIA_TYPE.pdf, bytes: stored.bytes },
    actor: { id: "t" },
    ts: TS,
  });
  assert.equal(out.accepted, true, JSON.stringify(out.problems));
  return stored.byteHash;
};

describe("extractStructure (#30, #153)", () => {
  it("turns the stored PDF into GROBID TEI and page-anchored text, attached as a version derived from the PDF", async () => {
    const pdfHash = await withPdf();
    const out = await extractStructure(
      { workspace, libraryRoot: "lib", sourceId: "S-0001" },
      { post: async () => ({ status: 200, body: TEI }), now: () => new Date(TS) },
    );
    assert.equal(out.status, "extracted", JSON.stringify(out));
    assert.equal(out.consolidated, false);
    assert.ok(
      (out.blocks.paragraph ?? 0) >= 2 && out.blocks.figure === 1 && out.blocks.table === 1,
    );
    assert.deepEqual(out.pages, [1, 2, 3]);
    const { state } = loadCatalogState(root());
    const tei = state.assets.find((a) => a.mediaType === ASSET_MEDIA_TYPE.tei);
    assert.equal(tei?.derivedFrom, pdfHash);
    assert.equal(tei?.extractor, "grobid-0.9.1+processFulltextDocument");
    const text = state.assets.find(
      (a) => a.mediaType === ASSET_MEDIA_TYPE.text && a.derivedFrom === tei?.byteHash,
    );
    assert.equal(text?.extractor, "grobid-tei@1");
  });

  it("takes the engine from its context: any provider's raw output is stored as an asset derived from the PDF", async () => {
    const pdfHash = await withPdf();
    const out = await extractStructure(
      { workspace, libraryRoot: "lib", sourceId: "S-0001" },
      {
        now: () => new Date(TS),
        provider: {
          id: "fake",
          version: "1",
          availability: async () => ({ status: "available" }),
          structure: async () => ({
            status: "ok",
            raw: {
              bytes: Buffer.from(TEI),
              mediaType: ASSET_MEDIA_TYPE.tei,
              extractor: "fake-1",
            },
          }),
        },
      },
    );
    assert.equal(out.status, "extracted", JSON.stringify(out));
    const tei = loadCatalogState(root()).state.assets.find(
      (a) => a.mediaType === ASSET_MEDIA_TYPE.tei,
    );
    assert.equal(tei?.derivedFrom, pdfHash);
    assert.equal(tei?.extractor, "fake-1");
  });

  it("reports a missing PDF or an unavailable GROBID and writes nothing", async () => {
    const before = loadCatalogState(root()).state.versions.length;
    assert.equal(
      (
        await extractStructure(
          { workspace, libraryRoot: "lib", sourceId: "S-0001" },
          { post: async () => ({ status: 200, body: TEI }) },
        )
      ).status,
      "no_pdf",
    );
    await withPdf();
    const down = await extractStructure(
      { workspace, libraryRoot: "lib", sourceId: "S-0001" },
      { post: async () => ({ status: 503, body: "" }) },
    );
    assert.equal(down.status, "engine_unavailable");
    assert.equal(
      loadCatalogState(root()).state.versions.length,
      before + 1,
      "only the PDF version exists",
    );
  });
});
