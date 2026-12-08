import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answerClose, shapeOf } from "../src/renderer/views/files/closeAsk.ts";
import { DocumentStore, type Port } from "../src/renderer/views/files/documents.ts";
import { filesUnsaved } from "../src/renderer/views/files/unsaved.ts";

/** A project of text files; a path in `unwritable` refuses its save with `reason`, as a full disk would. */
function project(files: Record<string, string>, unwritable: Record<string, string> = {}) {
  const writes: string[] = [];
  const port = {
    async request(method: string, params: Record<string, unknown>) {
      const path = params.path as string;
      if (method === "files.read2")
        return {
          format: "text",
          path,
          candidates: ["text"],
          bytes: 1,
          revision: `r-${path}`,
          facts: {},
          content: { text: files[path] },
        };
      if (method === "files.write") {
        const reason = unwritable[path];
        if (reason !== undefined) throw Object.assign(new Error(`io: ${reason}`), { code: "io" });
        writes.push(path);
        files[path] = params.text as string;
        return { revision: `r2-${path}` };
      }
      throw new Error(`unexpected ${method}`);
    },
  } as unknown as Port;
  return { store: new DocumentStore(port), writes, files };
}

async function opened(files: Record<string, string>, unwritable: Record<string, string> = {}) {
  const made = project(files, unwritable);
  for (const path of Object.keys(files)) await made.store.open(path);
  return made;
}
const type = (store: DocumentStore, path: string, text: string) =>
  store.state(path).document?.setText(text);

describe("closing a tab: what is asked", () => {
  it("a clean tab closes at once, with no question", async () => {
    const { store } = await opened({ "a.txt": "one" });
    assert.deepEqual(store.dirtyPaths(["a.txt"]), []);
    assert.equal(shapeOf(store.dirtyPaths(["a.txt"])), "none");
  });

  it("a tab with unsaved text asks, in the form for one file", async () => {
    const { store } = await opened({ "a.txt": "one", "b.txt": "two" });
    type(store, "a.txt", "one!");
    assert.deepEqual(store.dirtyPaths(["a.txt", "b.txt"]), ["a.txt"]);
    assert.equal(shapeOf(["a.txt"]), "one");
  });

  it("several dirty files ask in the form for many, in the order of the tabs", async () => {
    const { store } = await opened({ "a.txt": "1", "b.txt": "2", "c.txt": "3" });
    type(store, "c.txt", "3!");
    type(store, "a.txt", "1!");
    assert.deepEqual(store.dirtyPaths(["a.txt", "b.txt", "c.txt"]), ["a.txt", "c.txt"]);
    assert.equal(shapeOf(["a.txt", "c.txt"]), "many");
  });

  it("text put back as it was is not unsaved", async () => {
    const { store } = await opened({ "a.txt": "one" });
    type(store, "a.txt", "one!");
    type(store, "a.txt", "one");
    assert.deepEqual(store.dirtyPaths(["a.txt"]), []);
  });
});

describe("closing a tab: each answer", () => {
  it("Save writes the text and then the tab may close", async () => {
    const { store, writes, files } = await opened({ "a.txt": "one" });
    type(store, "a.txt", "one!");
    assert.deepEqual(await answerClose(filesUnsaved(store, ["a.txt"]), "save"), { closed: true });
    assert.deepEqual(writes, ["a.txt"]);
    assert.equal(files["a.txt"], "one!");
    assert.equal(store.state("a.txt").document?.dirty, false);
  });

  it("Don't save closes and writes nothing", async () => {
    const { store, writes } = await opened({ "a.txt": "one" });
    type(store, "a.txt", "one!");
    assert.deepEqual(await answerClose(filesUnsaved(store, ["a.txt"]), "discard"), {
      closed: true,
    });
    assert.deepEqual(writes, []);
  });

  it("Cancel leaves the tab open with its text and writes nothing", async () => {
    const { store, writes } = await opened({ "a.txt": "one" });
    type(store, "a.txt", "one!");
    assert.deepEqual(await answerClose(filesUnsaved(store, ["a.txt"]), "cancel"), {
      closed: false,
    });
    assert.deepEqual(writes, []);
    assert.equal(store.state("a.txt").document?.text, "one!");
    assert.equal(store.state("a.txt").document?.dirty, true);
  });
});

describe("closing a tab: a save that fails", () => {
  it("keeps the tab open with its text and says the real reason", async () => {
    const { store } = await opened({ "a.txt": "one" }, { "a.txt": "No space left on device" });
    type(store, "a.txt", "one!");
    const outcome = await answerClose(filesUnsaved(store, ["a.txt"]), "save");
    assert.deepEqual(outcome, {
      closed: false,
      failure: { path: "a.txt", reason: "No space left on device" },
    });
    const document = store.state("a.txt").document;
    assert.equal(document?.text, "one!");
    assert.equal(document?.dirty, true);
  });

  it("a file that changed on disk is a failure too, and the text stays", async () => {
    const files = { "a.txt": "one" };
    const made = project(files);
    await made.store.open("a.txt");
    type(made.store, "a.txt", "one!");
    // The server refuses the write at the old revision.
    const refusing = {
      async request(method: string, params: Record<string, unknown>) {
        if (method === "files.write")
          throw Object.assign(new Error("conflict: changed"), {
            code: "conflict",
            data: { revision: "r-other" },
          });
        return (made.store as unknown as { port: Port }).port.request(
          method as never,
          params as never,
        );
      },
    } as unknown as Port;
    (made.store as unknown as { port: Port }).port = refusing;
    const outcome = await answerClose(filesUnsaved(made.store, ["a.txt"]), "save");
    assert.equal(outcome.closed, false);
    assert.equal(outcome.closed === false && outcome.failure?.path, "a.txt");
    assert.equal(made.store.state("a.txt").document?.text, "one!");
  });

  it("with several files, stops at the first that fails; the ones saved before it stay saved", async () => {
    const { store, writes } = await opened(
      { "a.txt": "1", "b.txt": "2", "c.txt": "3" },
      { "b.txt": "Permission denied" },
    );
    for (const path of ["a.txt", "b.txt", "c.txt"]) type(store, path, "x");
    const outcome = await answerClose(filesUnsaved(store, ["a.txt", "b.txt", "c.txt"]), "save");
    assert.deepEqual(outcome, {
      closed: false,
      failure: { path: "b.txt", reason: "Permission denied" },
    });
    assert.deepEqual(writes, ["a.txt"]);
    assert.deepEqual(store.dirtyPaths(["a.txt", "b.txt", "c.txt"]), ["b.txt", "c.txt"]);
  });

  it("Save again after the cause is gone saves the rest and closes", async () => {
    const unwritable: Record<string, string> = { "b.txt": "The disk is full" };
    const { store, writes } = await opened({ "a.txt": "1", "b.txt": "2" }, unwritable);
    for (const path of ["a.txt", "b.txt"]) type(store, path, "x");
    assert.equal(
      (await answerClose(filesUnsaved(store, ["a.txt", "b.txt"]), "save")).closed,
      false,
    );
    delete unwritable["b.txt"];
    const left = store.dirtyPaths(["a.txt", "b.txt"]);
    assert.deepEqual(await answerClose(filesUnsaved(store, left), "save"), { closed: true });
    assert.deepEqual(writes, ["a.txt", "b.txt"]);
  });
});
