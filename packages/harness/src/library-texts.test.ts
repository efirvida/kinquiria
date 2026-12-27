import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { validateLocator } from "@kinquiria/core";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  readAsset,
  registerTextExtractor,
  storeAsset,
} from "@kinquiria/library";
import {
  extractStructure,
  registerPdfExtractor,
  retrieveFromLibraryIndexed,
  sourceTexts,
} from "./index.js";
import { firstPdfjsTextExtractor } from "./pdfjs-text.js";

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
  retrieveFromLibraryIndexed({ workspace: library, libraryRoot: ".", query, ...extra } as never);

describe("retrieveFromLibraryIndexed", () => {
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
    assert.deepEqual(
      result.degraded.filter(({ sourceIds }) => sourceIds.length > 0),
      [{ reason: "no extracted text", sourceIds: ["S-0003"] }],
    );
  });

  it("names what the library cites about a question when it has nothing firm, or when it is asked", async () => {
    const reference =
      "Okonkwo, A. Moisture effects on the shear strength of epoxy joints. Composites, 2017.";
    const stored = storeAsset(
      library,
      Buffer.from(
        `<html><body><h2>Results</h2><p>Epoxy joints were loaded until they broke in every one of the tests.</p><h2>References</h2><p>${reference}</p></body></html>`,
      ),
    );
    await attachFullText({
      root: library,
      sourceId: "S-0003",
      versionKind: "publication",
      acquired: {
        byteHash: stored.byteHash,
        mediaType: ASSET_MEDIA_TYPE.html,
        bytes: stored.bytes,
      },
      actor: { id: "a" },
      ts: TS,
    });
    const gap = await ask("moisture shear strength");
    assert.equal(gap.status, "no_evidence", "a reference is not evidence");
    assert.deepEqual(gap.cited, [{ text: reference, citedBy: ["S-0003"] }]);
    assert.equal((await ask("epoxy joints loaded")).cited, undefined);
    const asked = await ask("epoxy joints strength", { cited: true });
    assert.equal(asked.status, "ok");
    assert.equal(asked.cited?.[0]?.text, reference);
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
      retrieveFromLibraryIndexed({ workspace: library, libraryRoot: "..", query: "x" }),
      /inside caller workspace/,
    );
  });

  it("indexes the GROBID text of a structure version whose PDF lives in an older version", async () => {
    const tei = readFileSync(
      new URL("../../library/src/grobid-fulltext.fixture.tei.xml", import.meta.url),
      "utf8",
    );
    const pdf = storeAsset(library, Buffer.from("%PDF-1.7\nbody\n%%EOF\n"));
    const attached = await attachFullText({
      root: library,
      sourceId: "S-0003",
      versionKind: "publication",
      acquired: { byteHash: pdf.byteHash, mediaType: ASSET_MEDIA_TYPE.pdf, bytes: pdf.bytes },
      actor: { id: "a" },
      ts: TS,
    });
    assert.equal(attached.accepted, true, JSON.stringify(attached.problems));
    const structured = await extractStructure(
      { workspace: library, libraryRoot: ".", sourceId: "S-0003" },
      { post: async () => ({ status: 200, body: tei }), now: () => new Date(TS) },
    );
    assert.equal(structured.status, "extracted", JSON.stringify(structured));
    const result = await ask("load ratios", { sourceIds: ["S-0003"] });
    assert.equal(result.status, "ok");
    assert.ok(
      result.hits.some((hit) => hit.extractor === "grobid-tei@1" && hit.kind === "table"),
      JSON.stringify(result.hits),
    );
    assert.equal(
      (await ask("error against degrees", { sourceIds: ["S-0003"] })).hits[0]?.extractor,
      "grobid-tei@1",
    );
  });

  it("rejects an empty query", async () => {
    await assert.rejects(ask("   "), /query is required/);
  });
});

/** A one-page PDF whose text is the given lines. */
function pdf(textLines: readonly string[]): Buffer {
  const content = textLines
    .map((line, i) => `BT /F1 12 Tf 72 ${700 - i * 14} Td (${line}) Tj ET`)
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

describe("retrieveFromLibraryIndexed and the PDF readers", () => {
  const PAPER = pdf([
    "Tidal turbines extract kinetic energy from the flow.",
    "Wake recovery limits the spacing of the array.",
  ]);
  const attachPdf = async () => {
    const stored = storeAsset(library, PAPER);
    const done = await attachFullText({
      root: library,
      sourceId: "S-0003",
      versionKind: "publication",
      acquired: { byteHash: stored.byteHash, mediaType: ASSET_MEDIA_TYPE.pdf, bytes: stored.bytes },
      actor: { id: "a" },
      ts: TS,
    });
    assert.equal(done.accepted, true, JSON.stringify(done.problems));
    return done;
  };
  const textExtractorOf = () =>
    loadCatalogState(library).state.assets.find(
      (a) =>
        a.mediaType === ASSET_MEDIA_TYPE.text &&
        a.derivedFrom !== undefined &&
        a.extractor?.includes("@") &&
        a.extractor !== "jats-text@1",
    )?.extractor;

  it("reads a new PDF with pdfjs-text@3, and the hits point into that text with their regions", async () => {
    const restore = registerPdfExtractor();
    try {
      const done = await attachPdf();
      assert.equal(done.text.status === "extracted" && done.text.extractor, "pdfjs-text@3");
    } finally {
      restore();
    }
    assert.equal(textExtractorOf(), "pdfjs-text@3");
    const result = await ask("wake recovery", { sourceIds: ["S-0003"] });
    assert.equal(result.status, "ok", JSON.stringify(result));
    assert.equal(result.hits[0]?.extractor, "pdfjs-text@3");
    assert.ok((result.hits[0]?.regions?.length ?? 0) > 0);
  });

  it("reads again, with today's reader, the PDF whose text an older one stored, and writes nothing in the library", async () => {
    const restore = registerTextExtractor(ASSET_MEDIA_TYPE.pdf, firstPdfjsTextExtractor);
    try {
      await attachPdf();
    } finally {
      restore();
    }
    const before = JSON.stringify(loadCatalogState(library).state);
    const result = await ask("wake recovery", { sourceIds: ["S-0003"] });
    assert.equal(result.hits[0]?.extractor, "pdfjs-text@3");
    assert.equal(textExtractorOf(), "pdfjs-text@1");
    assert.equal(JSON.stringify(loadCatalogState(library).state), before);
    assert.equal((await sourceTexts(library, ["S-0003"])).get("S-0003")?.older, false);
  });

  it("does not index a text whose extractor is no longer registered, and lists the source as degraded", async () => {
    const restore = registerTextExtractor(ASSET_MEDIA_TYPE.pdf, {
      id: "gone@1",
      extract: async () => ({
        text: "Wake recovery limits the spacing.",
        blocks: [
          {
            kind: "paragraph",
            section: "",
            text: "Wake recovery limits the spacing.",
            start: 0,
            end: 33,
          },
        ],
      }),
    });
    try {
      await attachPdf();
    } finally {
      restore();
    }
    const result = await ask("wake recovery", { sourceIds: ["S-0003"] });
    assert.equal(result.status, "no_evidence");
    assert.deepEqual(
      result.degraded.filter(({ sourceIds }) => sourceIds.length > 0),
      [{ reason: "no extracted text", sourceIds: ["S-0003"] }],
    );
  });
});
