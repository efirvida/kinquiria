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
      if (method === "files.create") {
        if (path in files) throw new Error("rejected: already exists");
        files[path] = given.text as string;
        bump(path);
        return { revision: revisions.get(path) };
      }
      if (method === "files.write") {
        if (!(path in files))
          throw Object.assign(new Error("not_found: not found"), { code: "not_found" });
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

  it("makes the file again when it was deleted outside with unsaved text on screen", async () => {
    const files: Record<string, string> = { "a.txt": "one" };
    const server = project(files);
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    store.state("a.txt").document?.setText("one, edited");
    delete files["a.txt"];
    await store.state("a.txt").document?.save();
    const document = store.state("a.txt").document;
    assert.equal(files["a.txt"], "one, edited");
    assert.equal(document?.dirty, false);
    assert.equal(document?.failure, undefined);
    document?.setText("and again");
    await store.state("a.txt").document?.save();
    assert.equal(files["a.txt"], "and again");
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

describe("a rename of an open file", () => {
  it("moves the buffer to the new path with its unsaved text, and nothing is reported as changed outside", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    store.state("a.txt").document?.setText("edited");
    // The server announces the old name gone before the person's host has moved the buffer.
    await store.changed(["a.txt"], { "a.txt": "absent" });
    store.moved("a.txt", "b.txt");
    assert.equal(store.state("a.txt").document, undefined);
    const moved = store.state("b.txt").document;
    assert.equal(moved?.path, "b.txt");
    assert.equal(moved?.text, "edited");
    assert.equal(moved?.dirty, true);
    assert.equal(moved?.conflict, undefined);
    assert.deepEqual(store.dirtyPaths(["a.txt", "b.txt"]), ["b.txt"]);
  });

  it("moves every buffer under a renamed folder", async () => {
    const server = project({ "d/a.txt": "one", "d/s/b.txt": "two", "d2/c.txt": "three" });
    const store = new DocumentStore(server.port);
    for (const path of ["d/a.txt", "d/s/b.txt", "d2/c.txt"]) await store.open(path);
    store.moved("d", "e");
    assert.equal(store.state("e/a.txt").document?.path, "e/a.txt");
    assert.equal(store.state("e/s/b.txt").document?.text, "two");
    assert.equal(store.state("d2/c.txt").document?.path, "d2/c.txt");
    assert.equal(store.state("d/a.txt").document, undefined);
  });

  it("saves every open file that has unsaved text before a build, and leaves the closed ones alone", async () => {
    const { port, calls } = project({ "a.tex": "a", "b.tex": "b", "c.tex": "c" });
    const store = new DocumentStore(port);
    await store.open("a.tex");
    await store.open("b.tex");
    store.state("a.tex").document?.setText("a1");
    assert.equal(await store.saveAll(["a.tex", "b.tex", "c.tex"]), undefined);
    assert.deepEqual(
      calls.filter(({ method }) => method === "files.write").map(({ params }) => params.path),
      ["a.tex"],
    );
  });

  it("says which file stopped it when one changed outside", async () => {
    const { port, outside } = project({ "a.tex": "a", "b.tex": "b" });
    const store = new DocumentStore(port);
    await store.open("a.tex");
    await store.open("b.tex");
    store.state("a.tex").document?.setText("a1");
    store.state("b.tex").document?.setText("b1");
    outside("a.tex", "theirs");
    assert.deepEqual(await store.saveAll(["a.tex", "b.tex"]), {
      path: "a.tex",
      conflict: true,
      reason: "",
    });
    assert.equal(store.state("a.tex").document?.dirty, true);
  });

  it("saves what was typed during a save that was already under way", async () => {
    const files = { "a.tex": "a" };
    const { port } = project(files);
    const store = new DocumentStore(port);
    await store.open("a.tex");
    store.state("a.tex").document?.setText("a1");
    const first = store.state("a.tex").document?.save();
    store.state("a.tex").document?.setText("a2");
    assert.equal(await store.saveAll(["a.tex"]), undefined);
    await first;
    assert.equal(files["a.tex"], "a2");
  });
});

describe("one buffer for Files and Analysis (ADR-0073 decision 2)", () => {
  const place = (tabs: string[]) => ({ paths: () => tabs });

  it("counts an open file once, and says whether another place holds it", async () => {
    const store = new DocumentStore(project({ "a.py": "one" }).port);
    const files = place(["a.py", "b.txt"]);
    const analysis = place(["a.py"]);
    store.place(files);
    const leave = store.place(analysis);
    assert.deepEqual(store.openPaths(), ["a.py", "b.txt"]);
    assert.equal(store.openElsewhere("a.py", files), true);
    assert.equal(store.openElsewhere("b.txt", files), false);
    leave();
    assert.equal(store.openElsewhere("a.py", files), false);
  });

  it("tells every place that a file was renamed", async () => {
    const store = new DocumentStore(project({ "a.py": "one" }).port);
    const told: string[][] = [];
    store.place({ paths: () => ["a.py"], moved: (from, to) => told.push([from, to]) });
    store.moved("a.py", "b.py");
    assert.deepEqual(told, [["a.py", "b.py"]]);
  });

  it("puts the text on disk before a run, also when it changed while it was being saved", async () => {
    const server = project({ "a.py": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.py");
    store.state("a.py").document?.setText("two");
    const first = store.state("a.py").document?.save();
    store.state("a.py").document?.setText("three");
    assert.equal(await store.saved("a.py"), true);
    await first;
    assert.deepEqual(
      server.calls.filter((c) => c.method === "files.write").map((c) => c.params.text),
      ["two", "three"],
    );
  });

  it("does not run over a file that changed outside", async () => {
    const server = project({ "a.py": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.py");
    store.state("a.py").document?.setText("two");
    server.outside("a.py", "theirs");
    assert.equal(await store.saved("a.py"), false);
    assert.equal(store.state("a.py").document?.text, "two");
    assert.equal(await store.saved("a.py"), false);
    assert.equal(await store.saved("gone.py"), false);
  });
});

describe("how the text is written", () => {
  it("another encoding is a change to save, and going back to the first is none", async () => {
    const server = project({ "a.txt": "one" });
    const store = new DocumentStore(server.port);
    await store.open("a.txt");
    store.state("a.txt").document?.setEncoding("latin1");
    assert.equal(store.state("a.txt").document?.dirty, true);
    store.state("a.txt").document?.setEncoding("utf-8");
    assert.equal(store.state("a.txt").document?.dirty, false);
    store.state("a.txt").document?.setEncoding("latin1");
    await store.state("a.txt").document?.save();
    assert.equal(server.calls.at(-1)?.params.encoding, "latin1");
    assert.equal(store.state("a.txt").document?.dirty, false);
    assert.equal(store.state("a.txt").document?.encoding, "latin1");
  });
});
