import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type SearchHit, searchLines, searchPattern } from "@kinquiria/formats";
import { DocumentStore, type Port } from "../src/renderer/views/files/documents.ts";
import { replaceInFiles, undoReplace } from "../src/renderer/views/files/replaceInFiles.ts";

/** A project of texts; a revision is the text itself. */
function project(files: Record<string, string>) {
  const port = {
    request: async (
      method: string,
      params: { path: string; text?: string; baseRevision?: string },
    ) => {
      const text = files[params.path];
      if (text === undefined) throw new Error("rejected: not found");
      if (method === "files.read2")
        return {
          path: params.path,
          format: "text",
          bytes: text.length,
          revision: text,
          content: { text },
        };
      if (method !== "files.write") throw new Error(`rejected: ${method}`);
      if (params.path === "locked.txt") throw new Error("rejected: the file is locked");
      if (params.baseRevision !== text) throw new Error("conflict: it changed");
      files[params.path] = params.text ?? "";
      return { revision: files[params.path] };
    },
  } as unknown as Port;
  return { files, store: new DocumentStore(port) };
}
const search = { query: "load" };
const found = (path: string, text: string): { path: string; hits: SearchHit[] } => ({
  path,
  hits: searchLines(text, searchPattern(search), 100),
});

describe("replace in files", () => {
  it("writes a closed file, and leaves an open one unsaved in its tab", async () => {
    const { files, store } = project({ "a.txt": "load a", "b.txt": "load b\nload b" });
    await store.open("b.txt");
    const chosen = [found("a.txt", "load a"), found("b.txt", "load b\nload b")];
    const done = await replaceInFiles(store, search, "force", chosen);
    assert.equal(done.matches, 3);
    assert.equal(files["a.txt"], "force a");
    assert.equal(files["b.txt"], "load b\nload b");
    assert.equal(store.state("b.txt").document?.text, "force b\nforce b");
    assert.equal(store.state("b.txt").document?.dirty, true);

    assert.deepEqual(await undoReplace(store, done), []);
    assert.equal(files["a.txt"], "load a");
    assert.equal(store.state("b.txt").document?.dirty, false);
  });

  it("one file that cannot be written says why and does not stop the others", async () => {
    const { files, store } = project({ "locked.txt": "load", "z.txt": "load" });
    const done = await replaceInFiles(store, search, "", [
      found("locked.txt", "load"),
      found("z.txt", "load"),
    ]);
    assert.deepEqual(done.refused, [{ path: "locked.txt", reason: "the file is locked" }]);
    assert.equal(files["z.txt"], "");
  });

  it("does not undo a file that somebody changed after", async () => {
    const { files, store } = project({ "a.txt": "load" });
    const done = await replaceInFiles(store, search, "force", [found("a.txt", "load")]);
    files["a.txt"] = "force, and more";
    assert.deepEqual(await undoReplace(store, done), ["a.txt"]);
    assert.equal(files["a.txt"], "force, and more");
  });
});
