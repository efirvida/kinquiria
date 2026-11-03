import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  FOLDER_IMPORT_ACTION_DIRECTORY,
  importPdfFolder,
  loadCatalogState,
} from "@kinquiria/library";
import type { FolderImportTask as Task } from "./protocol.js";
import { errorOf, type Harness, importFolderPdfs, withHarness } from "./test-support.js";

/**
 * Runs the fixture folder into the thesis and returns the finished task. S14: the run only fills the documents
 * to review, so each file carries the `sourceId` of its manual promotion (the typed identification acts on a source).
 */
async function imported(harness: Harness): Promise<Task> {
  return importFolderPdfs(harness, "papers", "thesis");
}

/**
 * Two PDFs whose headers read the same title, so the second is ambiguous with the first. The offline
 * reader gives no headers, so the folder is read here with a reader that does; the server then
 * acts on what is on disk, as it would after a run with a header engine.
 */
async function ambiguous({ fixture }: Harness): Promise<{ pendingId: string }> {
  const folder = join(fixture.projectDir, "heads");
  mkdirSync(folder, { recursive: true });
  for (const name of ["a.pdf", "b.pdf"]) writeFileSync(join(folder, name), `%PDF-${name}`);
  const report = await importPdfFolder({
    root: fixture.thesisRoot,
    folder,
    actor: { id: "test" },
    ts: "2026-10-31T00:00:00Z",
    deps: {
      listFiles: async () => ["a.pdf", "b.pdf"],
      readFile: async (path) => readFileSync(path),
      pdfText: async () => ({
        firstPagesText: "",
        header: { title: "Same header", authors: ["Ada Lovelace"] },
      }),
      resolveDoi: async () => undefined,
    },
  });
  const pendingId = report.files.find((file) => file.status === "ambiguous")?.pendingId;
  assert.ok(pendingId, "b.pdf is ambiguous with a.pdf");
  return { pendingId };
}

const fileOf = (task: Task, path: string) => {
  const file = task.result?.files.find((f) => f.path === path);
  assert.ok(file, `${path} is in the result`);
  return file;
};

test("a task row carries the folder, the library and the file being read, also in a later tasks.list", () =>
  withHarness(async (harness) => {
    const { call, events } = harness;
    const task = await imported(harness);
    assert.equal(task.folder, "papers");
    assert.equal(task.libraryId, "thesis");
    const reading = events
      .filter((e) => e.event === "task.updated")
      .map((e) => (e.data as { task: Task }).task)
      .filter((t) => t.progress?.current !== undefined);
    // Every PDF that is read is named before it is read; broken.pdf is first.
    assert.deepEqual(
      reading.map((t) => [
        t.progress?.current?.index,
        t.progress?.total,
        t.progress?.current?.path,
      ]),
      [
        [1, 6, "broken.pdf"],
        [2, 6, "known.pdf"],
        [3, 6, "new-a.pdf"],
        [4, 6, "new-b.pdf"],
        [5, 6, "other/notes.pdf"],
        [6, 6, "twin/notes.pdf"],
      ],
    );
    // A reloaded window reads the same fields from the server.
    const again = (await call("tasks.list", {})).tasks[0] as Task;
    assert.equal(again.folder, "papers");
    assert.equal(again.libraryId, "thesis");
  }));

test("the candidates of an ambiguous file are listed and a pick attaches the file as a recorded decision", () =>
  withHarness(async (harness) => {
    const { call, events, fixture } = harness;
    const twin = await ambiguous(harness);
    assert.ok(twin.pendingId);

    const listed = await call("import.folder.candidates", {
      libraryId: "thesis",
      pendingId: twin.pendingId,
    });
    assert.equal(listed.pendingId, twin.pendingId);
    assert.ok(listed.candidates.length >= 1);
    assert.equal(listed.decision, undefined);
    const pick = listed.candidates[0];
    assert.ok(pick);

    const done = await call("import.folder.pick", {
      libraryId: "thesis",
      folder: "heads",
      path: "b.pdf",
      pendingId: twin.pendingId,
      sourceId: pick.sourceId,
    });
    assert.equal(done.accepted, true, done.problems.join("; "));
    assert.equal(done.sourceId, pick.sourceId);
    // The decision is append-only, a person's, and names the actor.
    const records = readdirSync(join(fixture.thesisRoot, FOLDER_IMPORT_ACTION_DIRECTORY));
    assert.equal(records.length, 1);
    const after = await call("import.folder.candidates", {
      libraryId: "thesis",
      pendingId: twin.pendingId,
    });
    assert.equal(after.decision?.kind, "pick-candidate");
    assert.equal(after.decision?.decidedBy, "person");
    assert.equal(after.decision?.actor, "app:workbench");
    assert.equal(after.decision?.sourceId, pick.sourceId);
    assert.ok(
      events.some(
        (e) =>
          e.event === "library.changed" && (e.data as { libraryId: string }).libraryId === "thesis",
      ),
    );
    // A file is decided once.
    const again = await call("import.folder.keepAsNew", {
      libraryId: "thesis",
      folder: "heads",
      path: "b.pdf",
      pendingId: twin.pendingId,
    });
    assert.equal(again.accepted, false);
    assert.match(again.problems.join(" "), /already decided/);
  }));

test("keeping an ambiguous file as a new source admits the file alone", () =>
  withHarness(async (harness) => {
    const { call, fixture } = harness;
    const twin = await ambiguous(harness);
    const before = loadCatalogState(fixture.thesisRoot).state.sources.length;
    const done = await call("import.folder.keepAsNew", {
      libraryId: "thesis",
      folder: "heads",
      path: "b.pdf",
      pendingId: twin.pendingId,
    });
    assert.equal(done.accepted, true, done.problems.join("; "));
    assert.equal(loadCatalogState(fixture.thesisRoot).state.sources.length, before + 1);
    assert.ok(done.sourceId);
    assert.equal(
      (
        await call("import.folder.candidates", {
          libraryId: "thesis",
          pendingId: twin.pendingId,
        })
      ).decision?.kind,
      "keep-as-new",
    );
  }));

test("a decision about a file is refused with a reason when it cannot be taken, and writes nothing", () =>
  withHarness(async (harness) => {
    const { call, raw, fixture } = harness;
    const twin = await ambiguous(harness);
    const before = JSON.stringify(loadCatalogState(fixture.thesisRoot).state);
    const notCandidate = await call("import.folder.pick", {
      libraryId: "thesis",
      folder: "heads",
      path: "b.pdf",
      pendingId: twin.pendingId,
      sourceId: "S-0001",
    });
    assert.equal(notCandidate.accepted, false);
    assert.match(notCandidate.problems.join(" "), /not a candidate/);
    assert.equal(
      errorOf(await raw("import.folder.candidates", { libraryId: "thesis", pendingId: "P-9999" }))
        .code,
      "not_found",
    );
    assert.equal(
      errorOf(
        await raw("import.folder.keepAsNew", {
          libraryId: "lab-shared",
          folder: "heads",
          path: "b.pdf",
          pendingId: twin.pendingId,
        }),
      ).code,
      "read_only_library",
    );
    // T58: a folder a person chose outside the project is read, so a missing file is a refused decision with
    // its reason, not a boundary error.
    const missing = await call("import.folder.keepAsNew", {
      libraryId: "thesis",
      folder: "../elsewhere",
      path: "b.pdf",
      pendingId: twin.pendingId,
    });
    assert.equal(missing.accepted, false);
    assert.match(missing.problems.join(" "), /cannot read b\.pdf/);
    assert.equal(JSON.stringify(loadCatalogState(fixture.thesisRoot).state), before);
    assert.deepEqual(
      readdirSyncOrEmpty(join(fixture.thesisRoot, FOLDER_IMPORT_ACTION_DIRECTORY)),
      [],
    );
  }));

const readdirSyncOrEmpty = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

test("a typed title and DOI identify an unidentified file and show in the table, the detail and the filter", () =>
  withHarness(async (harness) => {
    const { call, fixture } = harness;
    const task = await imported(harness);
    const file = fileOf(task, "new-a.pdf");
    assert.equal(file.status, "unidentified");
    const sourceId = file.sourceId ?? "";
    const ref = `thesis:${sourceId}`;
    const importedTitle = (await call("library.source", { qualifiedRef: ref })).metadata.title;

    const done = await call("import.folder.identify", {
      libraryId: "thesis",
      path: "new-a.pdf",
      sourceId,
      doi: " https://doi.org/10.1234/Typed.One ",
      title: "A sparse solver typed by a person",
    });
    assert.equal(done.accepted, true, done.problems.join("; "));

    // The source records are untouched; only what is shown changes.
    const detail = await call("library.source", { qualifiedRef: ref });
    assert.equal(detail.metadata.title, "A sparse solver typed by a person");
    assert.equal(detail.metadata.doi, "10.1234/typed.one");
    assert.equal(detail.metadata.typed?.by, "person");
    assert.equal(detail.metadata.typed?.actor, "app:workbench");
    assert.equal(detail.metadata.typed?.resolved, false);
    assert.deepEqual(detail.metadata.typed?.fields, ["title", "doi"]);
    assert.notEqual(importedTitle, detail.metadata.title);
    assert.equal(
      loadCatalogState(fixture.thesisRoot).state.sources.find((s) => s.id === sourceId)?.title,
      importedTitle,
    );

    const rows = await call("library.sources", { libraryId: "thesis", limit: 100 });
    const row = rows.rows.find((r) => r.sourceId === sourceId);
    assert.equal(row?.title, "A sparse solver typed by a person");
    assert.equal(row?.typed?.by, "person");
    assert.equal(rows.rows.find((r) => r.sourceId !== sourceId)?.typed, undefined);

    // The free-text filter matches the typed title, not only the imported one.
    const found = await call("library.sources", { filter: "typed by a person" });
    assert.deepEqual(
      found.rows.map((r) => r.qualifiedRef),
      [ref],
    );
    assert.equal((await call("library.sources", { filter: importedTitle })).rows.length, 0);
  }));

test("a malformed DOI is refused with a reason and a refusal stores nothing", () =>
  withHarness(async (harness) => {
    const { call, raw, fixture } = harness;
    const task = await imported(harness);
    const sourceId = fileOf(task, "new-b.pdf").sourceId ?? "";
    const refused = await call("import.folder.identify", {
      libraryId: "thesis",
      path: "new-b.pdf",
      sourceId,
      doi: "not a doi",
    });
    assert.equal(refused.accepted, false);
    assert.match(refused.problems.join(" "), /not a valid DOI/);
    const empty = await call("import.folder.identify", {
      libraryId: "thesis",
      path: "new-b.pdf",
      sourceId,
    });
    assert.equal(empty.accepted, false);
    assert.deepEqual(
      readdirSyncOrEmpty(join(fixture.thesisRoot, FOLDER_IMPORT_ACTION_DIRECTORY)),
      [],
    );
    assert.equal(
      errorOf(
        await raw("import.folder.identify", {
          libraryId: "lab-shared",
          path: "new-b.pdf",
          sourceId,
          title: "x",
        }),
      ).code,
      "read_only_library",
    );
  }));

test("a typed identification cannot be typed again: the second is refused, nothing is written, the first still shows", () =>
  withHarness(async (harness) => {
    const { call, fixture } = harness;
    const task = await imported(harness);
    const sourceId = fileOf(task, "new-a.pdf").sourceId ?? "";
    const first = await call("import.folder.identify", {
      libraryId: "thesis",
      path: "new-a.pdf",
      sourceId,
      title: "First typed title",
    });
    assert.equal(first.accepted, true, first.problems.join("; "));
    const dir = join(fixture.thesisRoot, FOLDER_IMPORT_ACTION_DIRECTORY);
    const written = readdirSyncOrEmpty(dir);
    const bytes = readFileSync(join(dir, written[0] ?? ""), "utf8");

    const second = await call("import.folder.identify", {
      libraryId: "thesis",
      path: "new-a.pdf",
      sourceId,
      doi: "10.1234/second",
      title: "Second typed title",
    });
    assert.equal(second.accepted, false);
    assert.match(
      second.problems.join(" "),
      /^already decided: app:workbench typed this on \S+\. It cannot be typed again\.$/,
    );
    assert.deepEqual(readdirSyncOrEmpty(dir), written);
    assert.equal(readFileSync(join(dir, written[0] ?? ""), "utf8"), bytes);
    const detail = await call("library.source", { qualifiedRef: `thesis:${sourceId}` });
    assert.equal(detail.metadata.title, "First typed title");
    assert.equal(detail.metadata.doi, undefined);

    // Another file is unaffected.
    const otherId = fileOf(task, "new-b.pdf").sourceId ?? "";
    const other = await call("import.folder.identify", {
      libraryId: "thesis",
      path: "new-b.pdf",
      sourceId: otherId,
      title: "Other file title",
    });
    assert.equal(other.accepted, true, other.problems.join("; "));
  }));
