import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { importPdfFolder, loadCatalogState, registerTextExtractor } from "./index.js";

const ts = "2026-10-24T00:00:00Z";

test("folder import reports every PDF, sorts paths, attaches text and skips hashes on replay", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-import-"));
  const restore = registerTextExtractor("application/pdf", {
    id: "fixture@1",
    extract: () => ({
      text: "retrievable passage",
      blocks: [{ kind: "paragraph", section: "", text: "retrievable passage", start: 0, end: 19 }],
    }),
  });
  const files = new Map([
    ["z.pdf", "%PDF-unknown"],
    ["nested/b.PDF", "%PDF-header"],
    ["a.pdf", "%PDF-doi"],
    ["copy.pdf", "%PDF-doi"],
    ["broken.pdf", "unreadable"],
    ["ignored.txt", "ignore"],
  ]);
  const input = {
    root,
    folder: "/fixture",
    actor: { id: "test" },
    ts,
    deps: {
      listFiles: async () => [...files.keys()],
      readFile: async (path: string) => {
        if (path.endsWith("broken.pdf")) throw new Error("unreadable fixture");
        return Buffer.from(files.get(path.slice("/fixture/".length)) ?? "");
      },
      pdfText: async (bytes: Uint8Array) => {
        const text = Buffer.from(bytes).toString();
        return text.endsWith("doi")
          ? { firstPagesText: "doi:10.1234/EXAMPLE." }
          : text.endsWith("header")
            ? { firstPagesText: "", header: { title: "Header title", authors: ["Ada Lovelace"] } }
            : { firstPagesText: "" };
      },
      resolveDoi: async (doi: string) => {
        assert.equal(doi, "10.1234/example");
        return { title: "Resolved title", DOI: doi, type: "article-journal" };
      },
    },
  };
  try {
    const report = await importPdfFolder(input);
    assert.deepEqual(
      report.files.map((file) => [file.path, file.status]),
      [
        ["a.pdf", "identified"],
        ["broken.pdf", "failed"],
        ["copy.pdf", "skipped_known"],
        ["nested/b.PDF", "identified_from_header"],
        ["z.pdf", "unidentified"],
      ],
    );
    assert.deepEqual(report.counts, {
      identified: 1,
      identified_from_header: 1,
      ambiguous: 0,
      unidentified: 1,
      failed: 1,
      skipped_known: 1,
    });
    assert.equal(report.files[1]?.reason, "unreadable fixture");
    assert.ok(report.files[4]?.reason.includes("unidentified PDF: z.pdf"));
    const before = loadCatalogState(root).state;
    assert.equal(before.sources.length, 3);
    assert.equal(before.assets.filter((asset) => asset.mediaType === "application/pdf").length, 3);
    assert.ok(before.assets.some((asset) => asset.derivedFrom !== undefined));
    const replay = await importPdfFolder(input);
    assert.equal(replay.counts.skipped_known, 4);
    assert.equal(replay.counts.failed, 1);
    const after = loadCatalogState(root).state;
    assert.equal(after.sources.length, before.sources.length);
    assert.equal(after.versions.length, before.versions.length);
    assert.equal(after.imports.length, before.imports.length);
  } finally {
    restore();
    rmSync(root, { recursive: true, force: true });
  }
});

for (const offline of ["throw", "undefined"] as const) {
  test(`offline DOI resolution (${offline}) degrades and candidate titles stay ambiguous`, async () => {
    const root = mkdtempSync(join(tmpdir(), "folder-offline-"));
    try {
      const report = await importPdfFolder({
        root,
        folder: "/fixture",
        actor: { id: "test" },
        ts,
        deps: {
          listFiles: async () => ["a.pdf", "b.pdf", "c.pdf"],
          readFile: async (path: string) => Buffer.from(`%PDF-${path}`),
          pdfText: async (bytes: Uint8Array) => ({
            firstPagesText: "10.1234/offline",
            ...(Buffer.from(bytes).toString().endsWith("c.pdf")
              ? {}
              : { header: { title: "Same header", authors: ["Ada Lovelace"] } }),
          }),
          resolveDoi: async () => {
            if (offline === "throw") throw new Error("offline");
            return undefined;
          },
        },
      });
      assert.deepEqual(
        report.files.map((file) => file.status),
        ["identified_from_header", "ambiguous", "unidentified"],
      );
      assert.match(report.files[1]?.reason ?? "", /no-identifier-match/);
      const state = loadCatalogState(root).state;
      assert.equal(state.sources.length, 2);
      assert.equal(state.pending.length, 1);
      assert.equal(state.assets.filter((asset) => asset.mediaType === "application/pdf").length, 2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
