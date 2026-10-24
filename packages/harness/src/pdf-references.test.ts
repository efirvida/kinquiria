import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  admitImport,
  attachFullText,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  storeAsset,
} from "@gentle-science/library";
import { extractPdfReferences, listCandidates } from "./index.js";

const TS = "2026-10-24T12:00:00.000Z";
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
);
const TEI = `<TEI><text><back><listBibl>
<biblStruct xml:id="b0"><idno type="DOI">10.1000/known</idno><note type="raw_reference">Known work, p. 12.</note></biblStruct>
<biblStruct xml:id="b1"><idno type="DOI">10.1000/new</idno><note type="raw_reference">New work, p. 15.</note></biblStruct>
<biblStruct xml:id="b2"><note type="raw_reference">Unidentified work, p. 20.</note></biblStruct>
</listBibl></back></text></TEI>`;
let library: string;
let pdfVersion: string | undefined;
beforeEach(async () => {
  library = mkdtempSync(join(tmpdir(), "pdf-references-"));
  const ingested = ingestBibtex(
    "@article{a,\n title = {Citing paper},\n doi = {10.1000/paper}\n}\n@article{b,\n title = {Known work},\n doi = {10.1000/known}\n}\n",
  );
  const imported = await admitImport({
    root: library,
    importId: "I-0001",
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(library),
    actor: { id: "test" },
    ts: TS,
  });
  assert.equal(imported.accepted, true);
  const stored = storeAsset(library, PDF);
  const attached = await attachFullText({
    root: library,
    sourceId: "S-0001",
    versionKind: "publication",
    acquired: { ...stored, mediaType: "application/pdf" },
    actor: { id: "test" },
    ts: TS,
  });
  assert.equal(attached.accepted, true);
  assert.equal(attached.text.status, "not_extracted");
  pdfVersion = attached.versionId;
});
afterEach(() => rmSync(library, { recursive: true, force: true }));
const request = () => ({ workspace: library, libraryRoot: ".", sourceId: "S-0001" });
const snapshot = () => loadCatalogState(library).state;

describe("extractPdfReferences", () => {
  it("admits an edge with raw text and two pending references, exposes candidates, and replays without changes", async () => {
    // A newer non-PDF version must not hide the stored PDF version.
    const stored = storeAsset(library, Buffer.from("newer plain text"));
    await attachFullText({
      root: library,
      sourceId: "S-0001",
      versionKind: "correction",
      acquired: { ...stored, mediaType: "text/plain" },
      actor: { id: "test" },
      ts: TS,
    });
    let calls = 0;
    const context = {
      now: () => new Date(TS),
      post: async (url: string, form: { file: { bytes: Uint8Array } }) => {
        calls++;
        assert.equal(url, "http://localhost:8071/api/processReferences");
        assert.deepEqual(Buffer.from(form.file.bytes), PDF);
        return { status: 200, body: TEI };
      },
    };
    const result = await extractPdfReferences(
      { ...request(), grobidUrl: "http://localhost:8071" },
      context,
    );
    assert.equal(result.status, "extracted");
    assert.deepEqual([result.references, result.edges, result.pending], [3, 1, 2]);
    assert.deepEqual(result.problems, []);
    const state = snapshot();
    assert.equal(state.edges[0]?.citingVersionId, pdfVersion);
    assert.ok(JSON.stringify(state.mentions).includes("Known work, p. 12."));
    const candidates = await listCandidates(request());
    assert.deepEqual(
      candidates.candidates.map((c) => [c.doi, c.citedByCount, c.citedBy]),
      [["10.1000/new", 1, ["S-0001"]]],
    );
    assert.equal(candidates.withoutIdentifier, 1);
    assert.equal(candidates.omitted, 0);
    const again = await extractPdfReferences(
      { ...request(), grobidUrl: "http://localhost:8071" },
      context,
    );
    assert.equal(again.status, "extracted");
    assert.deepEqual([again.references, again.edges, again.pending], [3, 1, 2]);
    const after = snapshot();
    assert.deepEqual({ ...after, imports: state.imports }, state);
    assert.equal(after.imports.length, state.imports.length + 1);
    assert.equal(after.imports.at(-1)?.payloadHash, state.imports.at(-1)?.payloadHash);
    assert.equal(calls, 2);
  });

  it("reports no_pdf without calling GROBID or changing the library", async () => {
    const before = snapshot();
    const result = await extractPdfReferences(
      { ...request(), sourceId: "S-0002" },
      {
        post: async () => {
          throw new Error("must not call");
        },
      },
    );
    assert.equal(result.status, "no_pdf");
    assert.match(result.note, /another format/);
    assert.match(result.note, /Crossref/);
    assert.deepEqual(
      [result.references, result.edges, result.pending, result.problems],
      [0, 0, 0, []],
    );
    assert.deepEqual(snapshot(), before);
  });

  for (const failure of ["throws", "503"] as const) {
    it(`reports unavailable when post ${failure}, without changes`, async () => {
      const before = snapshot();
      const result = await extractPdfReferences(request(), {
        post: async () => {
          if (failure === "throws") throw new Error("private transport detail");
          return { status: 503, body: "" };
        },
      });
      assert.equal(result.status, "grobid_unavailable");
      assert.match(result.note, /GROBID=1 docker\/devcontainer.sh shell/);
      assert.match(result.note, /Nothing was changed/);
      assert.equal(JSON.stringify(result).includes("private transport detail"), false);
      assert.deepEqual(
        [result.references, result.edges, result.pending, result.problems],
        [0, 0, 0, []],
      );
      assert.deepEqual(snapshot(), before);
    });
  }

  it("reports an empty PDF extraction as no_references, not absence of citations", async () => {
    const before = snapshot();
    const result = await extractPdfReferences(request(), {
      post: async () => ({ status: 200, body: "<TEI/>" }),
    });
    assert.equal(result.status, "no_references");
    assert.match(result.note, /not evidence that the work cites nothing/);
    assert.deepEqual(
      [result.references, result.edges, result.pending, result.problems],
      [0, 0, 0, []],
    );
    assert.deepEqual(snapshot(), before);
  });

  it("refuses a non-loopback URL without calling post or writing", async () => {
    const before = snapshot();
    let calls = 0;
    const result = await extractPdfReferences(
      { ...request(), grobidUrl: "https://example.org" },
      {
        post: async () => {
          calls++;
          return { status: 200, body: TEI };
        },
      },
    );
    assert.equal(result.status, "failed");
    assert.match(result.note, /loopback/);
    assert.equal(calls, 0);
    assert.deepEqual(
      [result.references, result.edges, result.pending, result.problems],
      [0, 0, 0, []],
    );
    assert.deepEqual(snapshot(), before);
  });
});
