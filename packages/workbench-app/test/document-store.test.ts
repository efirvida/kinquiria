import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentStore, type Port } from "../src/renderer/views/files/documents.ts";

/** A project of text files, with the revision the server would give each and a log of what was asked. */
function project(files: Record<string, string>) {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  let counter = 0;
  const revisions = new Map<string, string>();
  const bump = (path: string) => revisions.set(path, `sha256:${path}-${++counter}`);
  for (const path of Object.keys(files)) bump(path);
  const port: Port = {
    async request(method, params) {
      const given = params as Record<string, unknown>;
      calls.push({ method, params: given });
      const path = given.path as string;
      if (method === "files.read2") {
        const text = files[path];
        if (text === undefined)
          throw Object.assign(new Error("not_found: not found"), { code: "not_found" });
        return {
          format: "text",
          path,
          candidates: ["text"],
          bytes: text.length,
          revision: revisions.get(path),
          facts: {},
          content: { text },
        };
      }
      if (method === "files.write") {
        if (given.baseRevision !== revisions.get(path))
          throw Object.assign(new Error("conflict: changed"), {
            code: "conflict",
            data: { revision: revisions.get(path) },
          });
        files[path] = given.text as string;
        bump(path);
        return { revision: revisions.get(path) };
      }
      throw new Error(`unexpected ${method}`);
    },
  } as Port;
  return {
    port,
    calls,
    /** Someone else wrote the file. */
    outside(path: string, text: string) {
      files[path] = text;
      bump(path);
      return revisions.get(path) as string;
    },
  };
}

describe("the host's document buffer", () => {
  it("keeps a tab's buffer while another tab is shown", async () => {
    const server = project({ "a.txt": "one", "b.txt": "two" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    store.state("a.txt").document?.setText("one, edited");
    await store.open("b.txt");
    await store.open("a.txt");
    const document = store.state("a.txt").document;
    assert.equal(document?.text, "one, edited");
    assert.equal(document?.dirty, true);
    assert.equal(server.calls.filter((call) => call.method === "files.read2").length, 2);
  });

  it("reloads a clean file that changed outside", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    const revision = server.outside("a.txt", "one, by someone else");
    await store.changed(["a.txt"], { "a.txt": revision });
    const document = store.state("a.txt").document;
    assert.equal(document?.text, "one, by someone else");
    assert.equal(document?.revision, revision);
    assert.equal(document?.dirty, false);
    assert.equal(document?.conflict, undefined);
  });

  it("learns the revision of a change that names none, and ignores one that is its own", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    await store.changed(["a.txt"]);
    assert.equal(store.state("a.txt").document?.text, "one");
    assert.equal(server.calls.filter((call) => call.method === "files.read2").length, 2);
    server.outside("a.txt", "two");
    await store.changed(["a.txt"]);
    assert.equal(store.state("a.txt").document?.text, "two");
  });

  it("keeps the edit of a dirty file that changed outside and marks the conflict", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    store.state("a.txt").document?.setText("mine");
    const revision = server.outside("a.txt", "theirs");
    await store.changed(["a.txt"], { "a.txt": revision });
    const document = store.state("a.txt").document;
    assert.equal(document?.text, "mine");
    assert.deepEqual(document?.conflict, { revision });

    // Saving at the old revision is refused and the edit stays; overwriting at theirs wins.
    await document?.save();
    assert.equal(store.state("a.txt").document?.text, "mine");
    assert.deepEqual(store.state("a.txt").document?.conflict, { revision });
    await store.state("a.txt").document?.save(revision);
    const saved = store.state("a.txt").document;
    assert.equal(saved?.dirty, false);
    assert.equal(saved?.conflict, undefined);
    assert.equal(saved?.text, "mine");
  });

  it("marks the conflict when a save is refused although no change was announced", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    store.state("a.txt").document?.setText("mine");
    const revision = server.outside("a.txt", "theirs");
    await store.state("a.txt").document?.save();
    assert.deepEqual(store.state("a.txt").document?.conflict, { revision });
    assert.equal(store.state("a.txt").document?.text, "mine");
  });

  it("saves at the base revision, and a clean save leaves nothing dirty", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    store.state("a.txt").document?.setText("two");
    await store.state("a.txt").document?.save();
    assert.equal(store.state("a.txt").document?.dirty, false);
    const write = server.calls.find((call) => call.method === "files.write");
    assert.equal(write?.params.text, "two");
    // The server's own echo of that write changes nothing.
    await store.changed(["a.txt"], { "a.txt": store.state("a.txt").document?.revision as string });
    assert.equal(store.state("a.txt").document?.text, "two");
  });

  it("asks for the text up to the edit limit, 2 MB", async () => {
    const server = project({ "a.txt": "one" });
    await new DocumentStore(server.port).open("a.txt");
    assert.equal(server.calls[0]?.params.maxBytes, 2 * 1024 * 1024);
  });

  it("writes nothing when a clean buffer is saved", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    await store.state("a.txt").document?.save();
    assert.equal(server.calls.filter((call) => call.method === "files.write").length, 0);
  });

  it("tells subscribers when a buffer changes, and keeps a failed read apart", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    let heard = 0;
    store.subscribe(() => heard++);
    await store.open("a.txt");
    const before = heard;
    store.state("a.txt").document?.setText("x");
    assert.ok(heard > before);
    await store.open("missing.txt");
    assert.equal(store.state("missing.txt").document, undefined);
    assert.match(store.state("missing.txt").error ?? "", /not found/);
    store.close("a.txt");
    assert.equal(store.state("a.txt").document, undefined);
  });
});
