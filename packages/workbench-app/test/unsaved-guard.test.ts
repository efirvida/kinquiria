import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createGuard, type Kind, type UnsavedDocument } from "../src/renderer/unsaved.ts";
import { answerClose } from "../src/renderer/views/files/close-answer.ts";

/** A document of any kind, with a save that writes (or refuses with `reason`) and a discard that records itself. */
function doc(kind: Kind, path: string, log: string[], reason?: string) {
  const state = { dirty: true };
  const made: UnsavedDocument = {
    kind,
    path,
    dirty: () => state.dirty,
    async save() {
      if (reason !== undefined) return reason;
      log.push(`save ${path}`);
      state.dirty = false;
      return undefined;
    },
    discard() {
      log.push(`discard ${path}`);
      state.dirty = false;
    },
  };
  return { made, state };
}

/** A source that holds a fixed list, as each view's own does over its own buffers. */
const source = (documents: UnsavedDocument[]) => ({
  documents: () => documents.filter((d) => d.dirty()),
});

describe("the shared unsaved guard: who is listed", () => {
  it("lists the dirty documents of every kind together, text files first, then notebooks, then maps", () => {
    const log: string[] = [];
    const guard = createGuard(() => undefined);
    const map = doc("map", "maps/m.canvas", log).made;
    const notebook = doc("notebook", "analysis/n.ipynb", log).made;
    const file = doc("file", "notes.txt", log).made;
    // Registered in any order: the list does not depend on it.
    guard.register(source([map]));
    guard.register(source([notebook]));
    guard.register(source([file]));
    assert.deepEqual(
      guard.documents().map((d) => d.path),
      ["notes.txt", "analysis/n.ipynb", "maps/m.canvas"],
    );
  });

  it("a clean document is not listed, and a view that is gone lists nothing", () => {
    const log: string[] = [];
    const guard = createGuard(() => undefined);
    const a = doc("file", "a.txt", log);
    const b = doc("notebook", "b.ipynb", log);
    const stop = guard.register(source([a.made]));
    guard.register(source([b.made]));
    a.state.dirty = false;
    assert.deepEqual(
      guard.documents().map((d) => d.path),
      ["b.ipynb"],
    );
    stop();
    b.state.dirty = false;
    assert.deepEqual(guard.documents(), []);
  });

  it("tells main the total across every view, once per change, and zero when they are gone", () => {
    const log: string[] = [];
    const reports: number[] = [];
    const guard = createGuard((n) => reports.push(n));
    const file = doc("file", "a.txt", log);
    const notebook = doc("notebook", "b.ipynb", log);
    const map = doc("map", "c.canvas", log);
    const stopFiles = guard.register(source([file.made]));
    const stopNotebooks = guard.register(source([notebook.made]));
    const stopMaps = guard.register(source([map.made]));
    assert.equal(reports.at(-1), 3);
    guard.changed();
    guard.changed();
    assert.deepEqual(reports, [1, 2, 3], "a repeated count is not told again");
    notebook.state.dirty = false;
    guard.changed();
    assert.equal(reports.at(-1), 2);
    stopFiles();
    assert.equal(reports.at(-1), 1);
    stopNotebooks();
    stopMaps();
    assert.equal(reports.at(-1), 0);
  });

  it("a question open in any view is a question open", () => {
    const guard = createGuard(() => undefined);
    let asking = false;
    guard.register({ documents: () => [], asking: () => asking });
    guard.register({ documents: () => [] });
    assert.equal(guard.asking(), false);
    asking = true;
    assert.equal(guard.asking(), true);
  });
});

describe("the shared unsaved guard: each answer", () => {
  it("Save all saves each document by its own save, in the order listed", async () => {
    const log: string[] = [];
    const guard = createGuard(() => undefined);
    guard.register(source([doc("map", "m.canvas", log).made]));
    guard.register(source([doc("file", "f.txt", log).made]));
    guard.register(source([doc("notebook", "n.ipynb", log).made]));
    const all = guard.documents();
    assert.deepEqual(await answerClose(all, "save"), { closed: true });
    assert.deepEqual(log, ["save f.txt", "save n.ipynb", "save m.canvas"]);
    assert.deepEqual(guard.documents(), []);
  });

  it("Don't save writes nothing and drops nothing by itself: the caller discards what it leaves", async () => {
    const log: string[] = [];
    const a = doc("file", "f.txt", log).made;
    assert.deepEqual(await answerClose([a], "discard"), { closed: true });
    assert.deepEqual(log, []);
  });

  it("Cancel writes nothing and keeps everything", async () => {
    const log: string[] = [];
    const a = doc("notebook", "n.ipynb", log);
    assert.deepEqual(await answerClose([a.made], "cancel"), { closed: false });
    assert.deepEqual(log, []);
    assert.equal(a.state.dirty, true);
  });
});

describe("the shared unsaved guard: a save that fails", () => {
  it("stops at the document that failed, names it, and keeps it and every one after it unsaved", async () => {
    const log: string[] = [];
    const guard = createGuard(() => undefined);
    guard.register(source([doc("file", "f.txt", log).made]));
    guard.register(source([doc("notebook", "n.ipynb", log, "The disk is full").made]));
    guard.register(source([doc("map", "m.canvas", log).made]));
    const outcome = await answerClose(guard.documents(), "save");
    assert.deepEqual(outcome, {
      closed: false,
      failure: { path: "n.ipynb", reason: "The disk is full" },
    });
    assert.deepEqual(
      log,
      ["save f.txt"],
      "the one before it stays saved; the one after it is not tried",
    );
    assert.deepEqual(
      guard.documents().map((d) => d.path),
      ["n.ipynb", "m.canvas"],
    );
  });

  it("Save again once the cause is gone saves the rest", async () => {
    const log: string[] = [];
    let reason: string | undefined = "Permission denied";
    const state = { dirty: true };
    const map: UnsavedDocument = {
      kind: "map",
      path: "m.canvas",
      dirty: () => state.dirty,
      async save() {
        if (reason !== undefined) return reason;
        log.push("save m.canvas");
        state.dirty = false;
        return undefined;
      },
      discard: () => undefined,
    };
    const file = doc("file", "f.txt", log).made;
    assert.equal((await answerClose([file, map], "save")).closed, false);
    reason = undefined;
    const left = [file, map].filter((d) => d.dirty());
    assert.deepEqual(await answerClose(left, "save"), { closed: true });
    assert.deepEqual(log, ["save f.txt", "save m.canvas"]);
  });
});

describe("jobs that run", () => {
  it("hold a close like unsaved text, and are told apart from it", () => {
    const told: number[] = [];
    const guard = createGuard((count) => told.push(count));
    guard.setJobs(["Long one", "Long one"]);
    assert.deepEqual(guard.jobs(), ["Long one", "Long one"]);
    assert.deepEqual(guard.documents(), []);
    guard.setJobs([]);
    assert.deepEqual(told, [2, 0]);
  });
});
