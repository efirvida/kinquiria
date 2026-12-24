import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { loadCatalogState, readAsset, sha256Bytes } from "@kinquiria/library";
import type { FolderImportTask as Task } from "./protocol.js";
import { errorOf, withHarness } from "./test-support.js";

const counts = (c: Partial<Record<string, number>>) => ({
  identified: 0,
  identified_from_header: 0,
  ambiguous: 0,
  unidentified: 0,
  failed: 0,
  skipped_known: 0,
  ...c,
});

test("import.folder.preview counts PDFs, other files and known content without writing", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const before = JSON.stringify(loadCatalogState(fixture.thesisRoot).state);
    assert.deepEqual(
      await call("import.folder.preview", { folder: "papers", libraryId: "thesis" }),
      {
        pdfs: 6,
        nonPdf: 1,
        alreadyKnown: 1,
        online: false,
      },
    );
    // A read-only library can be previewed: nothing is written.
    assert.deepEqual(
      await call("import.folder.preview", { folder: "papers", libraryId: "lab-shared" }),
      {
        pdfs: 6,
        nonPdf: 1,
        alreadyKnown: 0,
        online: false,
      },
    );
    assert.equal(JSON.stringify(loadCatalogState(fixture.thesisRoot).state), before);
    assert.equal(
      errorOf(await raw("import.folder.preview", { folder: "papers", libraryId: "nope" })).code,
      "not_found",
    );
    // T58: a folder a person chose is read wherever it is, so one that does not exist is not_found.
    assert.equal(
      errorOf(await raw("import.folder.preview", { folder: "../elsewhere", libraryId: "thesis" }))
        .code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("import.folder.preview", { folder: "papers" })).code,
      "invalid_params",
    );
  }));

test("import.folder.start refuses a read-only library, and an online lookup while the network is off", () =>
  withHarness(async ({ call, raw }) => {
    assert.equal(
      errorOf(
        await raw("import.folder.start", {
          folder: "papers",
          libraryId: "lab-shared",
          lookupOnline: false,
        }),
      ).code,
      "read_only_library",
    );
    assert.equal(
      errorOf(
        await raw("import.folder.start", {
          folder: "papers",
          libraryId: "thesis",
          lookupOnline: true,
        }),
      ).code,
      "network_not_granted",
    );
    assert.equal(
      errorOf(
        await raw("import.folder.start", {
          folder: "papers",
          libraryId: "nope",
          lookupOnline: false,
        }),
      ).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("import.folder.start", { folder: "papers", libraryId: "thesis" })).code,
      "invalid_params",
    );
    assert.deepEqual((await call("tasks.list", {})).tasks, []);
  }));

test("the files read so far are asked for while the folder is read, and the last answer is the result", () =>
  withHarness(async ({ call, raw, finished, server }) => {
    const seen: Promise<number>[] = [];
    server.subscribe((event) => {
      if (event.event !== "task.updated") return;
      const { task } = event.data as { task: Task };
      if (task.state !== "running" || (task.progress?.done ?? 0) === 0) return;
      if (task.progress?.current !== undefined) return;
      const { done } = task.progress ?? { done: 0 };
      // Each progress says how many files have a row; the caller asks only for the last one.
      seen.push(
        call("import.folder.files", { taskId: task.id, from: done - 1 }).then(
          ({ files }) => files.length,
        ),
      );
    });
    const { taskId } = await call("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    });
    const done = await finished(taskId);
    const counted = await Promise.all(seen);
    assert.equal(counted.length, 6);
    assert.ok(counted.every((count) => count >= 1));
    const { files } = await call("import.folder.files", { taskId, from: 0 });
    assert.deepEqual(files, done.result?.files);
    assert.equal(
      errorOf(await raw("import.folder.files", { taskId: "T-9999", from: 0 })).code,
      "not_found",
    );
  }));

test("a folder import gives the event loop a turn between files, so progress can leave the server", () =>
  withHarness(async ({ call, finished, server }) => {
    // A turn of the loop is what lets a socket write go out: it is what a timer or setImmediate waits for.
    const order: string[] = [];
    server.subscribe((event) => {
      if (event.event !== "task.updated") return;
      const { task } = event.data as { task: Task };
      if (task.state !== "running" || task.progress === undefined) return;
      order.push(`progress ${task.progress.done}`);
      setImmediate(() => order.push(`turn after ${task.progress?.done}`));
    });
    const { taskId } = await call("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    });
    await finished(taskId);
    // Each PDF that is read is followed by a turn before the next file's progress is published.
    // (broken.pdf and known.pdf stop before the reading, so files 1 and 2 may follow each other.)
    for (let done = 2; done < 6; done++) {
      assert.ok(
        order.indexOf(`turn after ${done}`) < order.indexOf(`progress ${done + 1}`),
        `no turn between file ${done} and file ${done + 1}: ${order.join(", ")}`,
      );
    }
  }));

test("a folder import reports progress after each file, in order, and survives in tasks.list", () =>
  withHarness(async ({ call, finished, events, fixture }) => {
    const { taskId } = await call("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    });
    const done = await finished(taskId);
    assert.equal(done.state, "done");
    // S14: the PDFs are kept in the documents to review, so none is admitted and none is ambiguous here.
    assert.deepEqual(done.result?.counts, counts({ failed: 1, skipped_known: 1, unidentified: 4 }));
    assert.deepEqual(
      done.result?.files.map((f) => [f.path, f.status]),
      [
        ["broken.pdf", "failed"],
        ["known.pdf", "skipped_known"],
        ["new-a.pdf", "unidentified"],
        ["new-b.pdf", "unidentified"],
        ["other/notes.pdf", "unidentified"],
        ["twin/notes.pdf", "unidentified"],
      ],
    );
    assert.equal(done.result?.cancelled, false);
    assert.equal(done.result?.nonPdf, 1);
    assert.equal(done.result?.leftOut.length, 1);
    // A file that was read says which document it waits as; the others wait nowhere.
    const waiting = (await call("imports.list", {})).documents;
    for (const file of done.result?.files ?? [])
      assert.equal(
        waiting.find((row) => row.id === file.documentId)?.source.endsWith(file.path) ?? false,
        file.status === "unidentified",
        file.path,
      );

    const updates = events
      .filter((e) => e.event === "task.updated")
      .map((e) => (e.data as { task: Task }).task)
      // The updates that name the file being read are asserted in folder-import.test.ts.
      .filter((t) => t.progress?.current === undefined);
    assert.ok(updates.every((t) => t.id === taskId));
    assert.deepEqual(
      updates.map((t) => [t.state, t.progress?.done]),
      [
        ["queued", undefined],
        ["running", undefined],
        ["running", 0],
        ["running", 1],
        ["running", 2],
        ["running", 3],
        ["running", 4],
        ["running", 5],
        ["running", 6],
        ["done", 6],
      ],
    );
    assert.equal(updates[8]?.progress?.total, 6);
    assert.equal(updates[8]?.progress?.nonPdf, 1);
    assert.equal(updates.at(-1)?.result?.counts.failed, 1);
    const changed = events.filter((e) => e.event === "library.changed");
    assert.ok(changed.length >= 1);
    assert.ok(changed.every((e) => (e.data as { libraryId: string }).libraryId === "thesis"));

    // The server, not a window, holds the task: a later list (a reloaded window) still has it.
    const again = (await call("tasks.list", {})).tasks;
    assert.deepEqual(
      again.map((t) => [t.id, t.kind, t.owner, t.state]),
      [[taskId, "folder_import", "app", "done"]],
    );
    // The library got no source from the folder: its PDFs are in the documents to review.
    assert.equal(loadCatalogState(fixture.thesisRoot).state.sources.length, 12);
    assert.equal((await call("imports.list", {})).documents.length, 4);
  }));

test("cancel stops between files and a second run resumes with skipped_known and no duplicates", () =>
  withHarness(async ({ call, server, finished, events, fixture }) => {
    const stop = server.subscribe((event) => {
      const task = (event.data as { task?: Task }).task;
      if (
        event.event === "task.updated" &&
        task?.progress?.done === 2 &&
        task.state === "running"
      ) {
        void server.handle({
          id: "cancel-1",
          method: "import.folder.cancel",
          params: { taskId: task.id },
        });
      }
    });
    const { taskId } = await call("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    });
    const cancelled = await finished(taskId);
    stop();
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.result?.cancelled, true);
    assert.equal(cancelled.progress?.done, 2);
    assert.equal(cancelled.result?.files.length, 2);
    const sourcesAfterCancel = loadCatalogState(fixture.thesisRoot).state.sources.length;
    assert.equal(sourcesAfterCancel, 12);

    const second = await call("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    });
    const resumed = await finished(second.taskId);
    assert.equal(resumed.state, "done");
    assert.deepEqual(
      resumed.result?.counts,
      counts({ failed: 1, skipped_known: 1, unidentified: 4 }),
    );
    const third = await finished(
      (
        await call("import.folder.start", {
          folder: "papers",
          libraryId: "thesis",
          lookupOnline: false,
        })
      ).taskId,
    );
    // The PDFs still wait: a re-run reads them again into the same documents (the inbox key), and only the
    // library's own known file is skipped.
    assert.deepEqual(
      third.result?.counts,
      counts({ failed: 1, skipped_known: 1, unidentified: 4 }),
    );
    assert.equal(loadCatalogState(fixture.thesisRoot).state.sources.length, 12);
    assert.equal((await call("imports.list", {})).documents.length, 4);
    assert.equal((await call("tasks.list", {})).tasks.length, 3);
    assert.ok(events.some((e) => e.event === "task.updated"));
  }));

test("cancel answers for an unknown task and is harmless on a finished one", () =>
  withHarness(async ({ call, raw, finished }) => {
    assert.equal(
      errorOf(await raw("import.folder.cancel", { taskId: "T-9999" })).code,
      "not_found",
    );
    assert.equal(errorOf(await raw("import.folder.cancel", {})).code, "invalid_params");
    const { taskId } = await call("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    });
    await finished(taskId);
    assert.deepEqual(await call("import.folder.cancel", { taskId }), { taskId, state: "done" });
  }));

test("a folder that cannot be imported ends as a failed task with a generic error", () =>
  withHarness(async ({ call, finished }) => {
    const { taskId } = await call("import.folder.start", {
      folder: "does-not-exist",
      libraryId: "thesis",
      lookupOnline: false,
    });
    const failed = await finished(taskId);
    assert.equal(failed.state, "failed");
    assert.equal(failed.result, undefined);
    assert.doesNotMatch(JSON.stringify(failed), /\/tmp|ENOENT|wb-library/);
  }));

test("library.importFile on one PDF keeps it in the documents to review with the DOI its text holds; promoting it names the record", () =>
  withHarness(async ({ call, fixture }) => {
    const sources = () => loadCatalogState(fixture.thesisRoot).state.sources.length;
    const before = sources();
    // new-b.pdf cites doi:10.5555/unresolved.1 in its text; offline, nothing resolves it.
    const report = await call("library.importFile", {
      path: "papers/new-b.pdf",
      libraryId: "thesis",
    });
    assert.equal(report.format, "pdf");
    assert.deepEqual(report.admitted, []);
    assert.equal(report.documentIds.length, 1, JSON.stringify(report));
    assert.equal(report.documents, 1);
    assert.equal(sources(), before, "the library got no source");
    const [id] = report.documentIds;
    assert.ok(id);
    const waiting = (await call("imports.list", {})).documents.find((d) => d.id === id);
    assert.equal(waiting?.source, "papers/new-b.pdf");
    assert.equal(waiting?.state, "waiting");
    assert.equal(waiting?.fields.doi, "10.5555/unresolved.1");
    assert.equal(waiting?.outcome, "from_header");
    // The same file again is recognised: the inbox holds one document for it.
    const again = await call("library.importFile", {
      path: "papers/new-b.pdf",
      libraryId: "thesis",
    });
    assert.deepEqual(again.documentIds, [id]);
    assert.equal(again.alreadyInInbox, 1);
    assert.equal((await call("imports.list", {})).documents.length, 1);
    // Promoting it makes the source: the DOI it held, and its file name as the title it had no other.
    const promoted = await call("imports.promote", { id, libraryId: "thesis" });
    const detail = await call("library.source", { qualifiedRef: `thesis:${promoted.sourceId}` });
    assert.deepEqual(
      detail.metadata.identifiers.map(({ scheme, value }) => [scheme, value]),
      [["doi", "10.5555/unresolved.1"]],
    );
    assert.equal(detail.metadata.title, "new-b");
    // Once the library holds the file, it is recognised as known and nothing waits for it.
    const known = await call("library.importFile", {
      path: "papers/new-b.pdf",
      libraryId: "thesis",
    });
    assert.deepEqual(known.documentIds, []);
    assert.deepEqual(known.matched, [promoted.sourceId]);
  }));

test("library.importFile takes one PDF alone: the other PDFs of its folder are not touched", () =>
  withHarness(async ({ call, raw, fixture }) => {
    const sources = () => loadCatalogState(fixture.thesisRoot).state.sources.length;
    const before = sources();
    const first = await call("library.importFile", {
      path: "papers/new-a.pdf",
      libraryId: "thesis",
    });
    assert.equal(first.format, "pdf");
    assert.equal(first.entries, 1);
    assert.equal(first.documentIds.length, 1, JSON.stringify(first));
    assert.deepEqual(first.admitted, []);
    assert.deepEqual(first.problems, []);
    // Only that file: new-b.pdf and the rest of the folder stayed where they were, and no source was made.
    assert.equal(sources(), before);
    assert.equal((await call("imports.list", {})).documents.length, 1);
    // The same file again is recognised, not held twice.
    const again = await call("library.importFile", {
      path: "papers/new-a.pdf",
      libraryId: "thesis",
    });
    assert.deepEqual(again.documentIds, first.documentIds);
    assert.equal(again.alreadyInInbox, 1);
    assert.equal((await call("imports.list", {})).documents.length, 1);
    assert.equal(sources(), before);
    // A read-only library refuses it, as it does for a reference file.
    assert.equal(
      errorOf(
        await raw("library.importFile", { path: "papers/new-a.pdf", libraryId: "lab-shared" }),
      ).code,
      "read_only_library",
    );
    // T58: a file a person chose outside the project is read; one that does not exist is not_found.
    assert.equal(
      errorOf(await raw("library.importFile", { path: "../outside.pdf", libraryId: "thesis" }))
        .code,
      "not_found",
    );
  }));

const fileOf = (task: Task, path: string) => {
  const file = task.result?.files.find((f) => f.path === path);
  if (file === undefined) throw new Error(path + " is not in the result");
  return file;
};

/** The documents to review hold the PDFs of an import until a person promotes them (S14, T61). */
const inboxOf = (projectDir: string) => layoutPath(projectDir, "imports");

const PAPERS_PDFS = [
  "papers/new-a.pdf",
  "papers/new-b.pdf",
  "papers/other/notes.pdf",
  "papers/twin/notes.pdf",
];

test("a PDF from a folder lands in the documents to review with its bytes, and no library source is made (S14)", () =>
  withHarness(async ({ call, finished, fixture }) => {
    const before = loadCatalogState(fixture.thesisRoot).state;
    const { taskId } = await call("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    });
    const task = await finished(taskId);
    assert.equal(task.state, "done");
    // The file-level outcomes keep their meaning; none of them is a library source.
    assert.equal(fileOf(task, "new-a.pdf").status, "unidentified");
    assert.equal(fileOf(task, "new-a.pdf").sourceId, undefined);
    const after = loadCatalogState(fixture.thesisRoot).state;
    assert.equal(after.sources.length, before.sources.length);
    assert.equal(after.assets.length, before.assets.length);

    const { documents } = await call("imports.list", {});
    assert.deepEqual(documents.map((d) => d.source).sort(), PAPERS_PDFS);
    for (const document of documents) {
      assert.equal(document.format, "pdf");
      assert.equal(document.state, "waiting");
      assert.equal(document.libraryId, "thesis");
    }
    assert.equal(documents.find((d) => d.source === "papers/new-a.pdf")?.outcome, "nothing");
    assert.equal(documents.find((d) => d.source === "papers/new-b.pdf")?.outcome, "from_header");

    // The bytes are held in the inbox, under the layout a library uses, so a promotion can attach them.
    const bytes = readFileSync(join(fixture.projectDir, "papers/new-a.pdf"));
    assert.deepEqual(readAsset(inboxOf(fixture.projectDir), sha256Bytes(bytes)), bytes);
    assert.equal(
      after.assets.some((asset) => asset.byteHash === sha256Bytes(bytes)),
      false,
    );
  }));

test("promoting a PDF document attaches its bytes and full text, as a direct PDF import did", () =>
  withHarness(async ({ call, finished, fixture }) => {
    const { taskId } = await call("import.folder.start", {
      folder: "papers",
      libraryId: "thesis",
      lookupOnline: false,
    });
    await finished(taskId);
    const { documents } = await call("imports.list", {});
    const document = documents.find((d) => d.source === "papers/new-a.pdf");
    assert.ok(document);
    const promoted = await call("imports.promote", { id: document.id, libraryId: "thesis" });

    const row = (await call("library.sources", { libraryId: "thesis", limit: 100 })).rows.find(
      (r) => r.sourceId === promoted.sourceId,
    );
    assert.equal(row?.pdf, "attached");
    const bytes = readFileSync(join(fixture.projectDir, "papers/new-a.pdf"));
    const state = loadCatalogState(fixture.thesisRoot).state;
    const pdf = state.assets.find((asset) => asset.byteHash === sha256Bytes(bytes));
    assert.ok(pdf, "the library holds the PDF's bytes");
    assert.deepEqual(readAsset(fixture.thesisRoot, pdf.byteHash), bytes);
    const text = state.assets.find((asset) => asset.derivedFrom === pdf.byteHash);
    assert.ok(text, "the full text was extracted from the attached PDF");
    assert.match(
      readAsset(fixture.thesisRoot, text.byteHash).toString("utf8"),
      /Fresh paper about sparse solvers/,
    );
    const waiting = (await call("imports.list", {})).documents.find((d) => d.id === document.id);
    assert.equal(waiting?.state, "promoted");
  }));

test("a re-import of the same folder does not duplicate a waiting document, and a known file is still skipped", () =>
  withHarness(async ({ call, finished }) => {
    const run = async () => {
      const { taskId } = await call("import.folder.start", {
        folder: "papers",
        libraryId: "thesis",
        lookupOnline: false,
      });
      return finished(taskId);
    };
    const first = await run();
    const ids = (await call("imports.list", {})).documents.map((d) => d.id);
    assert.equal(ids.length, PAPERS_PDFS.length);

    const again = await run();
    assert.equal(again.state, "done");
    assert.deepEqual(
      (await call("imports.list", {})).documents.map((d) => d.id),
      ids,
    );
    // The per-file outcomes are reported as before; the already-held known file is still known.
    assert.equal(fileOf(again, "known.pdf").status, "skipped_known");
    assert.deepEqual(
      first.result?.files.map((f) => f.path),
      again.result?.files.map((f) => f.path),
    );
  }));

/** A one-page PDF whose text is one line. */
function pdfSaying(line: string): string {
  const stream = `BT /F1 12 Tf 72 720 Td (${line}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const at = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  const rows = offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  return `${body}xref\n0 6\n0000000000 65535 f \n${rows}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

test("with the network on, the DOI a file says is looked up and its document is found", () => {
  const asked: string[] = [];
  const http = {
    get: async (url: string) => {
      asked.push(url);
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          message: {
            title: ["Fatigue of bonded joints"],
            DOI: "10.5555/found.1",
            type: "journal-article",
            author: [{ family: "Okonkwo", given: "A." }],
            issued: { "date-parts": [[2019]] },
          },
        }),
      };
    },
  };
  return withHarness(
    async ({ call, finished, fixture }) => {
      mkdirSync(join(fixture.projectDir, "found"));
      writeFileSync(
        join(fixture.projectDir, "found", "a.pdf"),
        pdfSaying("Fatigue doi 10.5555/found.1 end"),
      );
      const preview = await call("import.folder.preview", { folder: "found", libraryId: "thesis" });
      assert.equal(preview.online, true);
      const { taskId } = await call("import.folder.start", {
        folder: "found",
        libraryId: "thesis",
        lookupOnline: true,
      });
      const done = await finished(taskId);
      assert.deepEqual(done.result?.counts, counts({ identified: 1 }));
      const [row] = (await call("imports.list", {})).documents;
      assert.equal(row?.outcome, "identified");
      assert.equal(row?.fields.title, "Fatigue of bonded joints");
      assert.equal(asked.length, 1);
    },
    { http },
  );
});
