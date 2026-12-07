import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type HttpResponse, recordedHttp } from "@kinquiria/discovery";
import {
  ASSET_MEDIA_TYPE,
  acquisitionState,
  admitImport,
  extractText,
  extractTextAsync,
  extractTextWithAsync,
  ingestBibtex,
  LibraryCatalog,
  loadCatalogState,
  loadLibraryState,
  readAsset,
} from "@kinquiria/library";
import {
  acquireForSource,
  extractPdfText,
  popplerInstalled,
  registerPdfExtractor,
} from "./index.js";

function pdf(pages: string[]): Buffer {
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  ];
  pages.forEach((text, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${3 + pages.length * 2} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`,
    );
    const content = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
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

const needsPoppler = { skip: popplerInstalled() ? false : "Poppler is not installed" };

describe("extractPdfText", () => {
  it(
    "returns one block per page, named by page, whose ranges slice the text back exactly",
    needsPoppler,
    async () => {
      const result = await extractPdfText(
        pdf(["Selected result is 42 units.", "Second page holds 17 units."]),
      );
      assert.ok("text" in result);
      if (!("text" in result)) return;
      assert.deepEqual(
        result.blocks.map((b) => [b.kind, b.section]),
        [
          ["page", "page 1"],
          ["page", "page 2"],
        ],
      );
      for (const block of result.blocks)
        assert.equal(result.text.slice(block.start, block.end), block.text);
      assert.match(result.blocks[1]?.text ?? "", /Second page holds 17 units/);
    },
  );

  it("refuses what is not a PDF and does not run a process for it", async () => {
    const result = await extractPdfText(Buffer.from("<html>not a pdf</html>"));
    assert.ok("reason" in result);
  });

  it("registers as the application/pdf extractor and hands back the previous one", async () => {
    assert.equal(extractText(ASSET_MEDIA_TYPE.pdf, pdf(["x"])).status, "not_extracted");
    const restore = registerPdfExtractor();
    try {
      const text = await extractTextAsync(ASSET_MEDIA_TYPE.pdf, pdf(["Hello extractor"]));
      assert.equal(text.status, "extracted");
      assert.equal((text as { extractor: string }).extractor, "pdfjs-text@1");
      // The poppler reader stays registered by its id, so text it made can be reproduced.
      const old = await extractTextWithAsync(
        "pdf-poppler@1",
        ASSET_MEDIA_TYPE.pdf,
        pdf(["Hello extractor"]),
      );
      if (popplerInstalled())
        assert.equal(old.status === "extracted" && old.extractor, "pdf-poppler@1");
      // Without Poppler the old reader is still registered and says why it read nothing.
      else
        assert.match(old.status === "not_extracted" ? old.reason : "", /Poppler is not installed/);
    } finally {
      restore();
    }
    const gone = await extractTextWithAsync("pdf-poppler@1", ASSET_MEDIA_TYPE.pdf, pdf(["x"]));
    assert.equal(gone.status, "not_extracted");
    assert.match(
      (await extractTextAsync(ASSET_MEDIA_TYPE.pdf, pdf(["x"]))).status,
      /not_extracted/,
    );
  });
});

const JATS = Buffer.from(
  '<?xml version="1.0"?><article><front><article-meta><title-group><article-title>Meshes</article-title></title-group></article-meta></front><body><sec><title>Intro</title><p>Adaptive refinement reduces error.</p></sec></body></article>',
);
const bytes = (b: Buffer, type: string): HttpResponse => ({
  status: 200,
  headers: { "content-type": type },
  body: "",
  bytes: b,
});
const json = (value: unknown): HttpResponse => ({
  status: 200,
  headers: {},
  body: JSON.stringify(value),
});
const TS = "2026-10-24T12:00:00.000Z";

let library: string;
beforeEach(async () => {
  library = mkdtempSync(join(tmpdir(), "acquire-tool-"));
  const ingested = ingestBibtex(
    "@article{p,\n  title = {Meshes},\n  doi = {10.1000/paper},\n  author = {Lovelace, A.},\n  year = 2015\n}\n@article{q,\n  title = {Only a URL},\n  author = {Babbage, C.},\n  year = 2016,\n  url = {https://example.org/q}\n}\n",
  );
  const outcome = await admitImport({
    root: library,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(library),
    actor: { id: "agent-1" },
    ts: TS,
  });
  assert.equal(outcome.accepted, true);
});
afterEach(() => rmSync(library, { recursive: true, force: true }));

const EUROPEPMC = "www.ebi.ac.uk/europepmc/webservices/rest";
const recordings = {
  [`${EUROPEPMC}/search`]: json({
    resultList: { result: [{ pmcid: "PMC123", isOpenAccess: "Y" }] },
  }),
  [`${EUROPEPMC}/PMC123/fullTextXML`]: bytes(JATS, "text/xml"),
};
const run = (extra: Record<string, unknown> = {}, rec: Record<string, HttpResponse> = recordings) =>
  acquireForSource(
    {
      workspace: library,
      libraryRoot: ".",
      sourceId: "S-0001",
      requestBudget: 10,
      ...extra,
    } as never,
    { env: {}, http: recordedHttp(rec), now: () => new Date(TS) },
  );

describe("acquireForSource", () => {
  it("finds the work's DOI in the library, acquires open full text and attaches it with its text", async () => {
    const result = await run();
    assert.equal(result.status, "attached");
    assert.equal(result.versionId, "V-0003");
    assert.equal(result.text.status, "extracted");
    assert.equal(result.attempts.at(-1)?.source, "europepmc");
    const { state } = loadCatalogState(library);
    assert.equal(state.acquisitions.length, 1);
    assert.equal(state.acquisitions[0]?.status, "stored");
    assert.equal(state.acquisitions[0]?.versionId, result.versionId);
    assert.equal(acquisitionState(state, "S-0001").state, "has_text");
    assert.deepEqual(
      state.assets.map((a) => a.mediaType),
      [ASSET_MEDIA_TYPE.jats, ASSET_MEDIA_TYPE.text],
    );
    assert.match(
      readAsset(library, state.assets[1]?.byteHash as string).toString("utf8"),
      /Adaptive refinement/,
    );
  });

  it("returns summaries only, never the bytes or a key", async () => {
    const result = await run();
    const text = JSON.stringify(result);
    assert.equal(text.includes("Adaptive refinement"), false);
  });

  it("writes no version or asset when no full text is found, but records the locations tried", async () => {
    const before = readdirSync(join(library, "library/versions")).length;
    const result = await run({}, {});
    assert.equal(result.status, "not_found");
    assert.ok(result.attempts.length > 0);
    assert.equal(readdirSync(join(library, "library/versions")).length, before);
    const { state } = loadCatalogState(library);
    assert.equal(state.assets.length, 0);
    assert.equal(state.acquisitions.length, 1);
    assert.equal(state.acquisitions[0]?.status, "not_found");
    assert.deepEqual(
      state.acquisitions[0]?.attempts,
      result.attempts.map((attempt) => ({ ...attempt, url: attempt.url.split(/[?#]/)[0] })),
    );
  });

  it("refuses a source with no DOI or arXiv id instead of guessing from the title", async () => {
    await assert.rejects(run({ sourceId: "S-0002" }), /no DOI or arXiv id/);
  });

  it("refuses an unknown source, a missing budget and a library outside the workspace", async () => {
    await assert.rejects(run({ sourceId: "S-9999" }), /source S-9999 does not exist/);
    await assert.rejects(run({ requestBudget: 0 }), /requestBudget/);
    await assert.rejects(run({ libraryRoot: ".." }), /inside caller workspace/);
  });

  it("the attached version is visible to the catalog", async () => {
    await run();
    assert.equal(LibraryCatalog.open(library).versionsOf("S-0001").length, 2);
  });
});

describe("acquireForSource with an open-access Elsevier article (#155)", () => {
  it("attaches the publisher XML and, when x-els-status is OK, its PDF to the same version", async () => {
    const { readFileSync } = await import("node:fs");
    const xml = readFileSync(
      new URL("../../discovery/src/elsevier-real.fixture.xml", import.meta.url),
    );
    const pdfBytes = pdf(["Page one of the article"]);
    const answer = async (url: string, init?: { headers?: Readonly<Record<string, string>> }) => {
      if (url.startsWith("https://api.elsevier.com/content/article/doi/"))
        return init?.headers?.Accept === "application/pdf"
          ? { status: 200, headers: { "x-els-status": "OK" }, body: "", bytes: pdfBytes }
          : { status: 200, headers: {}, body: xml.toString("utf8"), bytes: xml };
      return { status: 404, headers: {}, body: "" };
    };
    const result = await acquireForSource(
      { workspace: library, libraryRoot: ".", sourceId: "S-0001", requestBudget: 10 } as never,
      {
        env: { SCOPUS_API_KEY: "key-0123456789" },
        http: { get: answer, getBytes: answer },
        now: () => new Date(TS),
      },
    );
    assert.equal(result.status, "attached", JSON.stringify(result));
    const { state } = loadCatalogState(library);
    const version = state.versions.find((v) => v.id === result.versionId);
    const types = state.assets
      .filter((a) => version?.assetIds.includes(a.id))
      .map((a) => a.mediaType);
    assert.ok(types.includes(ASSET_MEDIA_TYPE.elsevierXml), types.join(","));
    assert.ok(types.includes(ASSET_MEDIA_TYPE.pdf), types.join(","));
    assert.equal(JSON.stringify(result).includes("key-0123456789"), false);
  });
});
