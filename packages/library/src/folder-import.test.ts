import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { slashed } from "@kinquiria/core/slashes";
import {
  FOLDER_IMPORT_ACTION_DIRECTORY,
  folderImportActions,
  folderImportCandidates,
  folderImportTypedIdentifications,
  identifyFolderImportFile,
  importPdfFolder,
  keepFolderImportFileAsNew,
  loadCatalogState,
  overlayTypedIdentifications,
  pickFolderImportCandidate,
  registerTextExtractor,
} from "./index.js";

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
      readFile: async (named: string) => {
        if (slashed(named).endsWith("broken.pdf")) throw new Error("unreadable fixture");
        return Buffer.from(files.get(slashed(named).slice("/fixture/".length)) ?? "");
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
          readFile: async (named: string) => Buffer.from(`%PDF-${slashed(named)}`),
          // Each file's own DOI: candidates differ by title only, so they stay ambiguous.
          pdfText: async (bytes: Uint8Array) => ({
            firstPagesText: `10.1234/offline-${Buffer.from(bytes).toString().slice(-5, -4)}`,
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
    readFile: async (named: string) => Buffer.from(`%PDF-${slashed(named)}`),
    pdfText: async (bytes: Uint8Array) => ({
      firstPagesText: "",
      header: { title: `Title ${Buffer.from(bytes).toString()}`, authors: ["Ada Lovelace"] },
    }),
    resolveDoi: async () => undefined,
  };
}

test("an unresolved PDF keeps the DOI its text holds and the title it read; the file name is only the fallback", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-unresolved-"));
  try {
    const report = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: {
        listFiles: async () => ["doi-only.pdf", "with-header.pdf", "plain.pdf"],
        readFile: async (named: string) => Buffer.from(`%PDF-${slashed(named)}`),
        pdfText: async (bytes: Uint8Array) => {
          const text = Buffer.from(bytes).toString();
          if (text.endsWith("doi-only.pdf"))
            return { firstPagesText: "Cited as doi:10.1234/Kept." };
          if (text.endsWith("with-header.pdf"))
            return {
              firstPagesText: "10.1234/header-doi",
              header: { title: "Title read from the page", authors: ["Ada Lovelace"] },
            };
          return { firstPagesText: "no identifier here" };
        },
        resolveDoi: async () => undefined,
      },
    });
    assert.deepEqual(
      report.files.map((file) => [file.path, file.status]),
      [
        ["doi-only.pdf", "unidentified"],
        ["plain.pdf", "unidentified"],
        ["with-header.pdf", "identified_from_header"],
      ],
    );
    const sources = loadCatalogState(root).state.sources;
    const doiOnly = sources.find((source) => source.title === "doi-only");
    assert.ok(doiOnly, "the DOI-only PDF keeps its file name as the title");
    assert.deepEqual(
      doiOnly.externalIds.map(({ scheme, value }) => [scheme, value]),
      [["doi", "10.1234/kept"]],
    );
    const header = sources.find((source) => source.title === "Title read from the page");
    assert.ok(header, "the header title is read, not the file name");
    assert.deepEqual(
      header.externalIds.map(({ scheme, value }) => [scheme, value]),
      [["doi", "10.1234/header-doi"]],
    );
    const plain = sources.find((source) => source.title === "plain");
    assert.ok(plain, "with no DOI and no header the file name stays the only title");
    assert.deepEqual(plain.externalIds, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("two different papers that share a DOI in their text are not merged when their titles differ", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-shared-doi-"));
  try {
    const report = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: {
        listFiles: async () => ["paper.pdf", "erratum.pdf"],
        readFile: async (named: string) => Buffer.from(`%PDF-${slashed(named)}`),
        pdfText: async (bytes: Uint8Array) => ({
          firstPagesText: "See doi:10.1234/shared.",
          header: {
            title: Buffer.from(bytes).toString().endsWith("paper.pdf")
              ? "The original paper"
              : "Erratum to the original paper",
          },
        }),
        resolveDoi: async () => undefined,
      },
    });
    assert.equal(report.files[0]?.status, "identified_from_header");
    assert.equal(report.files[1]?.status, "ambiguous");
    assert.equal(loadCatalogState(root).state.sources.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an admitted PDF reports the import record it was written under", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-import-id-"));
  try {
    const report = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: progressFixture(["one.pdf", "two.pdf"]),
    });
    const imports = loadCatalogState(root).state.imports.map((record) => record.id);
    for (const file of report.files) {
      assert.ok(file.importId, `${file.path} names its import record`);
      assert.ok(imports.includes(file.importId));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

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
        readFile: async (named: string) => {
          reads.push(slashed(named));
          return deps.readFile(slashed(named));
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

// ---------------------------------------------------------------- #209: people's decisions

const person = { id: "person:ada" };
const decideTs = "2026-10-31T00:00:00Z";

/** a.pdf is identified from its header; b.pdf has the same header title (ambiguous); c.pdf is unidentified. */
async function decisionFixture() {
  const root = mkdtempSync(join(tmpdir(), "folder-decide-"));
  const deps = {
    listFiles: async () => ["a.pdf", "b.pdf", "c.pdf"],
    readFile: async (named: string) =>
      Buffer.from(`%PDF-${slashed(named).slice(slashed(named).lastIndexOf("/") + 1)}`),
    pdfText: async (bytes: Uint8Array) => ({
      firstPagesText: "",
      ...(Buffer.from(bytes).toString().endsWith("c.pdf")
        ? {}
        : { header: { title: "Same header", authors: ["Ada Lovelace"] } }),
    }),
    resolveDoi: async () => undefined,
  };
  const report = await importPdfFolder({
    root,
    folder: "/fixture",
    actor: { id: "test" },
    ts,
    deps,
  });
  const ambiguous = report.files.find((file) => file.status === "ambiguous");
  const unidentified = report.files.find((file) => file.status === "unidentified");
  assert.ok(ambiguous?.pendingId && unidentified?.sourceId);
  return {
    root,
    deps,
    report,
    ambiguous,
    pendingId: ambiguous.pendingId,
    unidentified,
    request: {
      root,
      folder: "/fixture",
      path: "b.pdf",
      pendingId: ambiguous.pendingId,
      actor: person,
      ts: decideTs,
      readFile: deps.readFile,
    },
  };
}

test("an ambiguous file lists its candidates", async () => {
  const f = await decisionFixture();
  try {
    const view = folderImportCandidates(f.root, f.pendingId);
    assert.deepEqual(
      view?.candidates.map((candidate) => [candidate.sourceId, candidate.title, candidate.authors]),
      [["S-0001", "Same header", ["Ada Lovelace"]]],
    );
    assert.equal(view?.decision, undefined);
    assert.equal(folderImportCandidates(f.root, "Q-9999"), undefined);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("picking a candidate attaches the file to it and records the person's action append-only", async () => {
  const f = await decisionFixture();
  try {
    const sources = loadCatalogState(f.root).state.sources.length;
    const versionsBefore = loadCatalogState(f.root).state.versions.filter(
      (v) => v.sourceId === "S-0001",
    ).length;
    const outcome = await pickFolderImportCandidate({ ...f.request, sourceId: "S-0001" });
    assert.equal(outcome.accepted, true, outcome.problems.join("; "));
    const state = loadCatalogState(f.root).state;
    assert.equal(state.sources.length, sources, "no new source");
    assert.ok(
      state.versions.filter((version) => version.sourceId === "S-0001").length > versionsBefore,
    );
    const actions = folderImportActions(f.root);
    assert.equal(actions.length, 1);
    assert.deepEqual(
      [actions[0]?.kind, actions[0]?.actor.id, actions[0]?.decidedBy, actions[0]?.sourceId],
      ["pick-candidate", "person:ada", "person", "S-0001"],
    );
    assert.equal(actions[0]?.pendingId, f.pendingId);
    assert.equal(folderImportCandidates(f.root, f.pendingId)?.decision?.id, actions[0]?.id);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("picking is refused for a non-candidate, an unnamed actor, a second decision and a foreign file, writing nothing", async () => {
  const f = await decisionFixture();
  try {
    const versionsBefore = loadCatalogState(f.root).state.versions.length;
    const refused = [
      await pickFolderImportCandidate({ ...f.request, sourceId: "S-0002" }),
      await pickFolderImportCandidate({ ...f.request, sourceId: "S-0001", actor: { id: "" } }),
      await pickFolderImportCandidate({ ...f.request, sourceId: "S-0001", path: "a.pdf" }),
    ];
    for (const outcome of refused) assert.equal(outcome.accepted, false);
    assert.equal(folderImportActions(f.root).length, 0);
    assert.equal(loadCatalogState(f.root).state.versions.length, versionsBefore);
    assert.equal(
      (await pickFolderImportCandidate({ ...f.request, sourceId: "S-0001" })).accepted,
      true,
    );
    const again = await keepFolderImportFileAsNew(f.request);
    assert.equal(again.accepted, false);
    assert.match(again.problems.join(), /already decided by person:ada/);
    assert.equal(folderImportActions(f.root).length, 1);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("keeping as new source admits the file alone, however close the candidate, and records the person's action", async () => {
  const f = await decisionFixture();
  try {
    const sources = loadCatalogState(f.root).state.sources.length;
    const versionsBefore = loadCatalogState(f.root).state.versions.filter(
      (v) => v.sourceId === "S-0001",
    ).length;
    const outcome = await keepFolderImportFileAsNew(f.request);
    assert.equal(outcome.accepted, true, outcome.problems.join("; "));
    const state = loadCatalogState(f.root).state;
    assert.equal(state.sources.length, sources + 1);
    assert.equal(
      state.versions.filter((version) => version.sourceId === "S-0001").length,
      versionsBefore,
    );
    assert.notEqual(outcome.sourceId, "S-0001");
    const action = folderImportActions(f.root)[0];
    assert.deepEqual(
      [action?.kind, action?.actor.id, action?.sourceId],
      ["keep-as-new", "person:ada", outcome.sourceId],
    );
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

/** The offline shape: no header title, so the ambiguous file's title is its file name and its note says `unidentified PDF`. */
async function titlelessAmbiguousFixture() {
  const root = mkdtempSync(join(tmpdir(), "folder-titleless-"));
  const deps = {
    listFiles: async () => ["a.pdf", "twin/notes.pdf"],
    readFile: async (named: string) =>
      Buffer.from(`%PDF-${slashed(named).slice(slashed(named).lastIndexOf("/") + 1)}`),
    pdfText: async (bytes: Uint8Array) => ({
      firstPagesText: "",
      ...(Buffer.from(bytes).toString().endsWith("a.pdf")
        ? { header: { title: "notes", authors: ["Ada Lovelace"] } }
        : {}),
    }),
    resolveDoi: async () => undefined,
  };
  const report = await importPdfFolder({
    root,
    folder: "/fixture",
    actor: { id: "test" },
    ts,
    deps,
  });
  const ambiguous = report.files.find((file) => file.status === "ambiguous");
  assert.ok(ambiguous?.pendingId);
  return {
    root,
    pendingId: ambiguous.pendingId,
    request: {
      root,
      folder: "/fixture",
      path: "twin/notes.pdf",
      pendingId: ambiguous.pendingId,
      actor: person,
      ts: decideTs,
      readFile: deps.readFile,
    },
  };
}

test("an ambiguous file without a header title lists its candidates and can be picked", async () => {
  const f = await titlelessAmbiguousFixture();
  try {
    assert.match(
      loadCatalogState(f.root).state.pending.find((p) => p.id === f.pendingId)?.rawText ?? "",
      /unidentified PDF: twin\/notes\.pdf/,
    );
    assert.deepEqual(
      folderImportCandidates(f.root, f.pendingId)?.candidates.map((c) => c.sourceId),
      ["S-0001"],
    );
    const outcome = await pickFolderImportCandidate({ ...f.request, sourceId: "S-0001" });
    assert.equal(outcome.accepted, true, outcome.problems.join("; "));
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("an ambiguous file without a header title can be kept as a new source", async () => {
  const f = await titlelessAmbiguousFixture();
  try {
    const outcome = await keepFolderImportFileAsNew(f.request);
    assert.equal(outcome.accepted, true, outcome.problems.join("; "));
    assert.notEqual(outcome.sourceId, "S-0001");
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("a typed identification cannot be typed again: the second is refused, the first stands", async () => {
  const f = await decisionFixture();
  try {
    const sourceId = f.unidentified.sourceId as string;
    const first = await identifyFolderImportFile({
      root: f.root,
      path: "c.pdf",
      sourceId,
      title: "First guess",
      actor: person,
      ts: decideTs,
    });
    assert.equal(first.accepted, true, first.problems.join("; "));
    const file = join(f.root, FOLDER_IMPORT_ACTION_DIRECTORY, `${first.actionId}.json`);
    const bytes = readFileSync(file, "utf8");
    const second = await identifyFolderImportFile({
      root: f.root,
      path: "c.pdf",
      sourceId,
      doi: "10.1234/other",
      title: "Second guess",
      actor: { id: "person:grace" },
      ts: "2026-11-01T09:00:00Z",
    });
    assert.equal(second.accepted, false);
    assert.deepEqual(second.problems, [
      `already decided: ${person.id} typed this on ${decideTs}. It cannot be typed again.`,
    ]);
    assert.equal(readFileSync(file, "utf8"), bytes, "earlier record untouched");
    assert.equal(folderImportActions(f.root).length, 1, "nothing written on refusal");
    assert.equal(folderImportTypedIdentifications(f.root).get(sourceId)?.title, "First guess");
    const [shown] = overlayTypedIdentifications(f.root, [{ sourceId, title: "c" }]);
    assert.equal(shown?.title, "First guess");
    assert.equal(shown?.typed?.actor, person.id);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("typing one file does not stop another file from being typed", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-typed-twice-"));
  try {
    const report = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: {
        listFiles: async () => ["p.pdf", "q.pdf"],
        readFile: async (named: string) => Buffer.from(`%PDF-${slashed(named)}`),
        pdfText: async () => ({ firstPagesText: "" }),
        resolveDoi: async () => undefined,
      },
    });
    const [p, q] = report.files;
    assert.deepEqual([p?.status, q?.status], ["unidentified", "unidentified"]);
    const type = (file: typeof p, title: string) =>
      identifyFolderImportFile({
        root,
        path: file?.path as string,
        sourceId: file?.sourceId as string,
        title,
        actor: person,
        ts: decideTs,
      });
    assert.equal((await type(p, "P typed")).accepted, true);
    assert.equal((await type(p, "P again")).accepted, false);
    const other = await type(q, "Q typed");
    assert.equal(other.accepted, true, other.problems.join("; "));
    assert.equal(folderImportActions(root).length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a typed DOI is stored unresolved, offline, marked as typed by a person", async () => {
  const f = await decisionFixture();
  try {
    const sourceId = f.unidentified.sourceId as string;
    const outcome = await identifyFolderImportFile({
      root: f.root,
      path: "c.pdf",
      sourceId,
      doi: " https://doi.org/10.1234/ABC ",
      title: "The real title",
      actor: person,
      ts: decideTs,
    });
    assert.equal(outcome.accepted, true, outcome.problems.join("; "));
    const typed = folderImportTypedIdentifications(f.root).get(sourceId);
    assert.deepEqual(
      [
        typed?.doi,
        typed?.typedDoi,
        typed?.title,
        typed?.resolved,
        typed?.decidedBy,
        typed?.actor.id,
      ],
      [
        "10.1234/abc",
        "https://doi.org/10.1234/ABC",
        "The real title",
        false,
        "person",
        "person:ada",
      ],
    );
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("a malformed DOI, an empty identification, an unknown source and an identified file are refused with a reason", async () => {
  const f = await decisionFixture();
  try {
    const base = {
      root: f.root,
      path: "c.pdf",
      sourceId: f.unidentified.sourceId as string,
      actor: person,
      ts: decideTs,
    };
    const bad = await identifyFolderImportFile({ ...base, doi: "not-a-doi" });
    assert.equal(bad.accepted, false);
    assert.match(bad.problems.join(), /"not-a-doi" is not a valid DOI/);
    assert.match((await identifyFolderImportFile({ ...base })).problems.join(), /DOI or a title/);
    assert.equal(
      (await identifyFolderImportFile({ ...base, title: "x", sourceId: "S-9999" })).accepted,
      false,
    );
    const identified = await identifyFolderImportFile({
      ...base,
      title: "x",
      path: "a.pdf",
      sourceId: "S-0001",
    });
    assert.match(identified.problems.join(), /not kept as an unidentified file/);
    assert.equal(folderImportActions(f.root).length, 0);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("onReading names the file before it is read, in order, and before its result", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-reading-"));
  try {
    const log: string[] = [];
    await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      deps: { ...progressFixture(["b.pdf", "a.pdf"]) },
      onReading: (event) => log.push(`reading:${event.index}/${event.total}:${event.path}`),
      onFile: (event) => log.push(`file:${event.index}:${event.file.path}`),
    });
    assert.deepEqual(log, [
      "reading:1/2:a.pdf",
      "file:1:a.pdf",
      "reading:2/2:b.pdf",
      "file:2:b.pdf",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the overlay shows the typed values marked as typed by a person, and the source record stays byte-identical", async () => {
  const f = await decisionFixture();
  try {
    const sourceId = f.unidentified.sourceId as string;
    const file = join(f.root, "library/sources", `${sourceId}.json`);
    const before = readFileSync(file, "utf8");
    const item: { sourceId: string; title: string; libraryId: string; doi?: string } = {
      sourceId,
      title: "c",
      libraryId: "x",
    };
    assert.deepEqual(overlayTypedIdentifications(f.root, [item]), [item]);
    await identifyFolderImportFile({
      root: f.root,
      path: "c.pdf",
      sourceId,
      doi: "10.1234/abc",
      title: "The real title",
      actor: person,
      ts: decideTs,
    });
    const [shown] = overlayTypedIdentifications(f.root, [item]);
    assert.deepEqual(
      [
        shown?.title,
        shown?.doi,
        shown?.libraryId,
        shown?.typed?.by,
        shown?.typed?.actor,
        shown?.typed?.fields,
        shown?.typed?.resolved,
      ],
      ["The real title", "10.1234/abc", "x", "person", "person:ada", ["title", "doi"], false],
    );
    assert.equal(readFileSync(file, "utf8"), before, "source record unchanged");
    assert.equal(loadCatalogState(f.root).state.sources.find((s) => s.id === sourceId)?.title, "c");
    const other = { sourceId: "S-0001", title: "Same header" };
    assert.deepEqual(overlayTypedIdentifications(f.root, [other]), [other]);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("a PDF intake takes each file in place of admission: the library gets no source, asset or import (S14)", async () => {
  const root = mkdtempSync(join(tmpdir(), "folder-intake-"));
  const restore = registerTextExtractor("application/pdf", {
    id: "fixture@1",
    extract: () => ({ text: "", blocks: [] }),
  });
  const files = new Map([
    ["a.pdf", "%PDF-doi"],
    ["nested/b.pdf", "%PDF-header"],
    ["z.pdf", "%PDF-unknown"],
  ]);
  const handed: {
    path: string;
    status: string;
    title?: string;
    doi?: string;
    bytes: number;
  }[] = [];
  try {
    const report = await importPdfFolder({
      root,
      folder: "/fixture",
      actor: { id: "test" },
      ts,
      intake: (document) => {
        const { title, doi } = document.entry.fields;
        handed.push({
          path: document.path,
          status: document.status,
          ...(title === undefined ? {} : { title }),
          ...(doi === undefined ? {} : { doi }),
          bytes: document.bytes.byteLength,
        });
      },
      deps: {
        listFiles: async () => [...files.keys()],
        readFile: async (named: string) =>
          Buffer.from(files.get(slashed(named).slice("/fixture/".length)) ?? ""),
        pdfText: async (bytes: Uint8Array) => {
          const text = Buffer.from(bytes).toString();
          return text.endsWith("doi")
            ? { firstPagesText: "doi:10.1234/EXAMPLE." }
            : text.endsWith("header")
              ? { firstPagesText: "", header: { title: "Header title", authors: ["Ada Lovelace"] } }
              : { firstPagesText: "" };
        },
        resolveDoi: async (doi: string) => ({
          title: "Resolved title",
          DOI: doi,
          type: "article-journal",
        }),
      },
    });
    assert.deepEqual(
      report.files.map((file) => [file.path, file.status, file.sourceId]),
      [
        ["a.pdf", "identified", undefined],
        ["nested/b.pdf", "identified_from_header", undefined],
        ["z.pdf", "unidentified", undefined],
      ],
    );
    assert.deepEqual(
      handed.map((item) => [item.path, item.status, item.bytes > 0]),
      [
        ["a.pdf", "identified", true],
        ["nested/b.pdf", "identified_from_header", true],
        ["z.pdf", "unidentified", true],
      ],
    );
    assert.equal(handed[0]?.title, "Resolved title");
    assert.equal(handed[0]?.doi, "10.1234/example");
    assert.equal(handed[1]?.title, "Header title");
    assert.equal(
      handed[2]?.title,
      undefined,
      "a file with nothing read has no title, not its file name",
    );
    const state = loadCatalogState(root).state;
    assert.equal(state.sources.length, 0);
    assert.equal(state.assets.length, 0);
    assert.equal(state.imports.length, 0);
  } finally {
    restore();
    rmSync(root, { recursive: true, force: true });
  }
});
