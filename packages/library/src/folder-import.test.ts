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

function progressFixture(names: readonly string[]) {
  return {
    listFiles: async () => names,
    readFile: async (path: string) => Buffer.from(`%PDF-${path}`),
    pdfText: async (bytes: Uint8Array) => ({
      firstPagesText: "",
      header: { title: `Title ${Buffer.from(bytes).toString()}`, authors: ["Ada Lovelace"] },
    }),
    resolveDoi: async () => undefined,
  };
}

test("folder import reports start, per-file progress with running counts, and nonPdf", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-progress-"));
  const events: string[] = [];
  const seen: { index: number; total: number; path: string; counts: Record<string, number> }[] = [];
  try {
    const report = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: progressFixture(["b.pdf", "notes.txt", "a.pdf", "c.pdf", "img.png"]),
      onStart: (event) => events.push(`start:${event.total}:${event.nonPdf}`),
      onFile: (event) => {
        events.push(`file:${event.index}`);
        seen.push({
          index: event.index,
          total: event.total,
          path: event.file.path,
          counts: event.counts,
        });
      },
    });
    assert.deepEqual(events, ["start:3:2", "file:1", "file:2", "file:3"]);
    assert.deepEqual(
      seen.map((event) => [event.index, event.total, event.path]),
      [
        [1, 3, "a.pdf"],
        [2, 3, "b.pdf"],
        [3, 3, "c.pdf"],
      ],
    );
    // counts are copies of the running totals, not the live object.
    assert.deepEqual(
      seen.map((event) => event.counts.identified_from_header),
      [1, 2, 3],
    );
    assert.notEqual(seen[2]?.counts, report.counts);
    assert.equal(report.nonPdf, 2);
    assert.equal(report.cancelled, false);
    assert.equal(report.files.length, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an aborted signal stops between files and returns the partial report", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-cancel-"));
  const controller = new AbortController();
  const reads: string[] = [];
  const deps = progressFixture(["a.pdf", "b.pdf", "c.pdf"]);
  try {
    const report = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: {
        ...deps,
        readFile: async (path: string) => {
          reads.push(path);
          return deps.readFile(path);
        },
      },
      signal: controller.signal,
      onFile: (event) => {
        if (event.index === 1) controller.abort();
      },
    });
    assert.equal(report.cancelled, true);
    assert.deepEqual(
      report.files.map((file) => file.path),
      ["a.pdf"],
    );
    assert.equal(report.counts.identified_from_header, 1);
    assert.deepEqual(reads, ["/fixture/a.pdf"]);
    assert.equal(loadCatalogState(root).state.sources.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an already aborted signal imports nothing; aborting during the last file is not a cancel", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-cancel-edges-"));
  try {
    const before = new AbortController();
    before.abort();
    const none = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: progressFixture(["a.pdf"]),
      signal: before.signal,
    });
    assert.equal(none.cancelled, true);
    assert.equal(none.files.length, 0);
    const last = new AbortController();
    const done = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: progressFixture(["a.pdf"]),
      signal: last.signal,
      onFile: () => last.abort(),
    });
    assert.equal(done.cancelled, false);
    assert.equal(done.files.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("cancel then re-run completes the set with no duplicate source", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-resume-"));
  const controller = new AbortController();
  const input = {
    root,
    folder: "/fixture",
    actor: { id: "test" },
    ts,
    deps: progressFixture(["a.pdf", "b.pdf", "c.pdf"]),
  };
  try {
    const first = await importPdfFolder({
      ...input,
      signal: controller.signal,
      onFile: (event) => {
        if (event.index === 2) controller.abort();
      },
    });
    assert.equal(first.cancelled, true);
    assert.equal(first.files.length, 2);
    const second = await importPdfFolder(input);
    assert.equal(second.cancelled, false);
    assert.deepEqual(
      second.files.map((file) => [file.path, file.status]),
      [
        ["a.pdf", "skipped_known"],
        ["b.pdf", "skipped_known"],
        ["c.pdf", "identified_from_header"],
      ],
    );
    const state = loadCatalogState(root).state;
    assert.equal(state.sources.length, 3);
    assert.equal(new Set(state.sources.map((source) => source.id)).size, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
