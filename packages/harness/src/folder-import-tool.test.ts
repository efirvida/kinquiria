import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCatalogState } from "@kinquiria/library";
import { importFolder } from "./folder-import-tool.js";
import { retrieveFromLibraryIndexed } from "./retrieval-service.js";

// Same minimal object/xref construction as pdf-text.test.ts; no external PDF generator.
function fixturePdf(): Buffer {
  const content = "BT /F1 12 Tf 50 720 Td (Folder retrieval passage doi:10.1234/fixture) Tj ET";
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

const tei = `<TEI><teiHeader><fileDesc><sourceDesc><biblStruct><analytic><title>Fixture header</title><author><persName><forename>Ada</forename><surname>Lovelace</surname></persName></author></analytic><idno type="DOI">10.1234/fixture</idno></biblStruct></sourceDesc></fileDesc></teiHeader><text><body><p>Fixture text</p></body></text></TEI>`;

test("folder tool wires local GROBID and Crossref, skips known bytes, needs no interactive UI", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "folder-tool-"));
  mkdirSync(join(workspace, "pdfs/nested"), { recursive: true });
  writeFileSync(join(workspace, "pdfs/nested/paper.pdf"), fixturePdf());
  writeFileSync(join(workspace, "pdfs/ignore.txt"), "ignore");
  let requests = 0;
  let posts = 0;
  try {
    const request = { workspace, libraryRoot: "catalog", folder: "pdfs", requestBudget: 1 };
    const context = {
      now: () => new Date("2026-10-24T00:00:00Z"),
      post: async () => {
        posts++;
        return { status: 200, body: tei };
      },
      http: {
        get: async () => {
          requests++;
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({
              message: {
                title: ["Fixture header"],
                DOI: "10.1234/fixture",
                author: [{ given: "Ada", family: "Lovelace" }],
              },
            }),
          };
        },
      },
    };
    const report = await importFolder(request, context);
    assert.equal(report.files[0]?.path, "nested/paper.pdf");
    assert.equal(report.files[0]?.status, "identified");
    assert.equal(requests, 1);
    assert.equal(posts, 1);
    const state = loadCatalogState(join(workspace, "catalog")).state;
    assert.equal(state.sources.length, 1);
    assert.equal(state.sources[0]?.externalIds[0]?.value, "10.1234/fixture");
    assert.ok(state.assets.some((asset) => asset.mediaType === "application/pdf"));
    const retrieved = await retrieveFromLibraryIndexed({
      workspace,
      libraryRoot: "catalog",
      query: "Folder retrieval passage",
    });
    assert.equal(retrieved.status, "ok");
    assert.equal(retrieved.hits[0]?.sourceId, report.files[0]?.sourceId);
    const replay = await importFolder(request, context);
    assert.equal(replay.counts.skipped_known, 1);
    assert.equal(requests, 1);
    assert.equal(posts, 1);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("unavailable GROBID falls back to Poppler; zero budget makes no Crossref request", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "folder-offline-tool-"));
  mkdirSync(join(workspace, "pdfs"));
  writeFileSync(join(workspace, "pdfs/unknown.pdf"), fixturePdf());
  let requests = 0;
  try {
    const report = await importFolder(
      { workspace, libraryRoot: "catalog", folder: "pdfs", requestBudget: 0 },
      {
        post: async () => ({ status: 503, body: "unavailable fixture" }),
        http: {
          get: async () => {
            requests++;
            throw new Error("offline");
          },
        },
      },
    );
    assert.equal(requests, 0);
    assert.equal(report.files[0]?.status, "unidentified");
    assert.match(report.files[0]?.reason ?? "", /DOI 10.1234\/fixture could not be resolved/);
    assert.equal(loadCatalogState(join(workspace, "catalog")).state.sources[0]?.title, "unknown");
    const retrieved = await retrieveFromLibraryIndexed({
      workspace,
      libraryRoot: "catalog",
      query: "Folder retrieval passage",
    });
    assert.equal(retrieved.status, "ok");
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("folder tool rejects escapes, symlinks and invalid budgets before writes or network", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "folder-boundaries-"));
  mkdirSync(join(workspace, "pdfs"));
  symlinkSync("/outside", join(workspace, "pdfs/link.pdf"));
  const context = {
    post: async () => {
      throw new Error("must not call GROBID");
    },
    http: {
      get: async () => {
        throw new Error("must not call HTTP");
      },
    },
  };
  try {
    for (const overrides of [
      { folder: "../escape" },
      { libraryRoot: "../escape" },
      { requestBudget: -1 },
      { folder: "pdfs" },
    ]) {
      await assert.rejects(
        importFolder(
          { workspace, libraryRoot: "catalog", folder: "pdfs", requestBudget: 1, ...overrides },
          context,
        ),
      );
      assert.equal(existsSync(join(workspace, "catalog")), false);
    }
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("folder tool passes onStart, onFile and signal through to the import unchanged", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "folder-progress-tool-"));
  mkdirSync(join(workspace, "pdfs"));
  writeFileSync(join(workspace, "pdfs/one.pdf"), fixturePdf());
  writeFileSync(join(workspace, "pdfs/two.pdf"), Buffer.concat([fixturePdf(), Buffer.from("\n")]));
  writeFileSync(join(workspace, "pdfs/notes.txt"), "ignore");
  const controller = new AbortController();
  const events: string[] = [];
  try {
    const report = await importFolder(
      { workspace, libraryRoot: "catalog", folder: "pdfs", requestBudget: 0 },
      {
        post: async () => ({ status: 503, body: "unavailable fixture" }),
        signal: controller.signal,
        onStart: (event) => events.push(`start:${event.total}:${event.nonPdf}`),
        onReading: (event) => events.push(`reading:${event.index}/${event.total}:${event.path}`),
        onFile: (event) => {
          events.push(`file:${event.index}/${event.total}:${event.file.path}`);
          controller.abort();
        },
      },
    );
    assert.deepEqual(events, ["start:2:1", "reading:1/2:one.pdf", "file:1/2:one.pdf"]);
    assert.equal(report.cancelled, true);
    assert.equal(report.nonPdf, 1);
    assert.equal(report.files.length, 1);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("an intake given to the folder tool takes each PDF in place of admission: the library gets no source (S14)", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "folder-intake-tool-"));
  mkdirSync(join(workspace, "pdfs"));
  writeFileSync(join(workspace, "pdfs/handed.pdf"), fixturePdf());
  const handed: { path: string; status: string; doi?: string; bytes: number }[] = [];
  try {
    const report = await importFolder(
      { workspace, libraryRoot: "catalog", folder: "pdfs", requestBudget: 0 },
      {
        post: async () => ({ status: 503, body: "unavailable fixture" }),
        intake: (document) => {
          const doi = document.entry.fields.doi;
          handed.push({
            path: document.path,
            status: document.status,
            ...(doi === undefined ? {} : { doi }),
            bytes: document.bytes.byteLength,
          });
        },
      },
    );
    assert.deepEqual(handed, [
      {
        path: "handed.pdf",
        status: "unidentified",
        doi: "10.1234/fixture",
        bytes: fixturePdf().byteLength,
      },
    ]);
    assert.equal(report.files[0]?.sourceId, undefined);
    assert.equal(loadCatalogState(join(workspace, "catalog")).state.sources.length, 0);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
