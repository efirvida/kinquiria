import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalogState } from "@kinquiria/library";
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
      },
    );
    // A read-only library can be previewed: nothing is written.
    assert.deepEqual(
      await call("import.folder.preview", { folder: "papers", libraryId: "lab-shared" }),
      {
        pdfs: 6,
        nonPdf: 1,
        alreadyKnown: 0,
      },
    );
    assert.equal(JSON.stringify(loadCatalogState(fixture.thesisRoot).state), before);
    assert.equal(
      errorOf(await raw("import.folder.preview", { folder: "papers", libraryId: "nope" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await raw("import.folder.preview", { folder: "../elsewhere", libraryId: "thesis" }))
        .code,
      "rejected",
    );
    assert.equal(
      errorOf(await raw("import.folder.preview", { folder: "papers" })).code,
      "invalid_params",
    );
  }));

test("import.folder.start refuses a read-only library and any online lookup", () =>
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
    assert.deepEqual(
      done.result?.counts,
      counts({ failed: 1, skipped_known: 1, unidentified: 3, ambiguous: 1 }),
    );
    assert.deepEqual(
      done.result?.files.map((f) => [f.path, f.status]),
      [
        ["broken.pdf", "failed"],
        ["known.pdf", "skipped_known"],
        ["new-a.pdf", "unidentified"],
        ["new-b.pdf", "unidentified"],
        ["other/notes.pdf", "unidentified"],
        ["twin/notes.pdf", "ambiguous"],
      ],
    );
    assert.equal(done.result?.cancelled, false);
    assert.equal(done.result?.nonPdf, 1);

    const updates = events
      .filter((e) => e.event === "task.updated")
      .map((e) => (e.data as { task: Task }).task);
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
    assert.equal(loadCatalogState(fixture.thesisRoot).state.sources.length, 15);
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
      counts({ failed: 1, skipped_known: 1, unidentified: 3, ambiguous: 1 }),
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
    // Everything that was imported is now known; only the broken and the ambiguous file repeat.
    assert.deepEqual(third.result?.counts, counts({ failed: 1, skipped_known: 4, ambiguous: 1 }));
    assert.equal(loadCatalogState(fixture.thesisRoot).state.sources.length, 15);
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
    assert.equal(first.admitted.length + first.problems.length, 1, JSON.stringify(first));
    // Only that file: new-b.pdf and the rest of the folder stayed where they were.
    assert.ok(sources() - before <= 1);
    // The same file again is recognised, not admitted twice.
    const again = await call("library.importFile", {
      path: "papers/new-a.pdf",
      libraryId: "thesis",
    });
    assert.deepEqual(again.admitted, []);
    assert.ok(sources() - before <= 1);
    // A read-only library refuses it, as it does for a reference file.
    assert.equal(
      errorOf(
        await raw("library.importFile", { path: "papers/new-a.pdf", libraryId: "lab-shared" }),
      ).code,
      "read_only_library",
    );
    // A path outside the project is refused.
    assert.equal(
      errorOf(await raw("library.importFile", { path: "../outside.pdf", libraryId: "thesis" }))
        .code,
      "rejected",
    );
  }));
