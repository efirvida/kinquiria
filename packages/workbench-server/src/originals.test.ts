import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { mkdtemp, realpath, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import type { PortSide } from "./browser.js";
import { createDocumentService, revisionOf } from "./documents.js";
import { createHistory } from "./history.js";
import { createOriginals } from "./originals.js";
import { discardTo, serveTrash, type Trash, trashOverPort } from "./trash.js";

const CSV = "id,mass\na,1\nb,2\n";

async function withProject(
  run: (h: Awaited<ReturnType<typeof made>>) => Promise<void>,
  trash?: Trash,
) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "wb-originals-")));
  const project = await made(dir, trash);
  try {
    await run(project);
  } finally {
    await project.history.settled();
    await rm(dir, { recursive: true, force: true });
  }
}
async function made(dir: string, trash?: Trash) {
  const now = () => new Date("2026-12-27T10:00:00Z");
  const history = createHistory({ projectDir: dir, now, changed: () => undefined });
  const originals = createOriginals({ projectDir: dir, now, changed: () => undefined });
  const documents = createDocumentService({
    projectDir: dir,
    history,
    originals,
    discard: discardTo(trash),
    changed: () => undefined,
  });
  const put = (path: string, text = CSV) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    return revisionOf(Buffer.from(text));
  };
  return { dir, history, originals, documents, put, at: (path: string) => join(dir, path) };
}
const refused = (work: Promise<unknown>, code: string, text: RegExp) =>
  assert.rejects(work, (error: Error & { code?: string }) => {
    assert.equal(error.code, code);
    assert.match(error.message, text);
    return true;
  });

test("a file kept as it came is not changed or deleted, a copy of it is, and it goes on being kept with another name", () =>
  withProject(async ({ originals, documents, put, at }) => {
    const revision = put("data/a.csv");
    await originals.keep({ path: "data/a.csv", keep: true });
    const read = await documents.read({ path: "data/a.csv" });
    assert.deepEqual(read.original, { at: "2026-12-27T10:00:00.000Z", changed: false });
    assert.equal(read.limit?.editable, false);
    const write = { path: "data/a.csv", text: "id\n", baseRevision: revision };
    await refused(documents.write(write), "rejected", /kept as it came/);
    await refused(documents.delete({ path: "data/a.csv", revision }), "rejected", /kept as it/);
    // On disk too: a script that opens it to write is refused by the system.
    assert.equal(statSync(at("data/a.csv")).mode & 0o222, 0);

    const copy = await documents.copy({ path: "data/a.csv" });
    assert.equal(copy.path, "data/a-copy.csv");
    await documents.write({ path: copy.path, text: "id\nz\n", baseRevision: copy.revision ?? "" });
    assert.equal(readFileSync(at("data/a.csv"), "utf8"), CSV);

    await documents.rename({ from: "data", to: "raw" });
    assert.equal(originals.of("data/a.csv"), undefined);
    await refused(documents.write({ ...write, path: "raw/a.csv" }), "rejected", /kept as it came/);

    await originals.keep({ path: "raw/a.csv", keep: false });
    await documents.write({ ...write, path: "raw/a.csv" });
    assert.equal(readFileSync(at("raw/a.csv"), "utf8"), "id\n");
  }));

test("another program can still replace it, and then it is said", () =>
  withProject(async ({ originals, documents, put, at }) => {
    put("a.csv");
    put("photo.png", "not really a picture");
    await originals.keep({ path: "a.csv", keep: true });
    await originals.keep({ path: "photo.png", keep: true });
    assert.equal((await documents.read({ path: "photo.png" })).original?.changed, false);
    chmodSync(at("a.csv"), 0o644);
    put("a.csv", "id,mass\na,9\n");
    assert.equal((await documents.read({ path: "a.csv" })).original?.changed, true);
  }));

test("a damaged list is not taken for one with nothing in it", () =>
  withProject(async ({ dir, originals, documents, put }) => {
    const revision = put("a.csv");
    await originals.keep({ path: "a.csv", keep: true });
    for (const damaged of ["{", "[]"]) {
      writeFileSync(layoutPath(dir, "originals"), damaged);
      await assert.rejects(documents.write({ path: "a.csv", text: "x\n", baseRevision: revision }));
    }
  }));

test("a table keeps how it was before it was first changed here, and only that", () =>
  withProject(async ({ documents, history, put }) => {
    let revision = put("a.csv");
    for (const text of ["id,mass\na,5\n", "id,mass\na,6\n"])
      ({ revision } = await documents.write({ path: "a.csv", text, baseRevision: revision }));
    const { named, versions } = await history.list("a.csv");
    assert.deepEqual(versions, []);
    assert.deepEqual(
      named.map(({ own }) => own),
      ["as-came"],
    );
    assert.equal((await history.read("a.csv", named[0]?.id as string)).toString(), CSV);
    // One the person starts empty here has nothing from before.
    const started = await documents.create({ path: "b.csv" });
    await documents.write({ path: "b.csv", text: "id\n", baseRevision: started.revision });
    assert.deepEqual((await history.list("b.csv")).named, []);
  }));

test("what is deleted goes to the trash; one that does not take it deletes nothing, until the person says for good", async () => {
  const taken: string[] = [];
  await withProject(
    async ({ documents, put, at }) => {
      const revision = put("a.txt", "one");
      await documents.delete({ path: "a.txt", revision });
      assert.deepEqual(taken, [at("a.txt")]);
      assert.equal(existsSync(at("a.txt")), false);
    },
    async (path) => {
      taken.push(path);
      await unlink(path);
    },
  );
  await withProject(
    async ({ documents, put, at }) => {
      const revision = put("a.txt", "one");
      await refused(documents.delete({ path: "a.txt", revision }), "no_trash", /nothing was/);
      assert.equal(existsSync(at("a.txt")), true);
      await documents.delete({ path: "a.txt", revision, forGood: true });
      assert.equal(existsSync(at("a.txt")), false);
    },
    () => Promise.reject(new Error("no trash on this drive")),
  );
});

test("a trash that never answers is not waited for", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-late-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "a.txt"), "words");
  const discard = discardTo(() => new Promise(() => {}), 20);
  await refused(discard(join(dir, "a.txt")), "no_trash", /does not answer, so nothing/);
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "words");
});

test("the trash is asked over the port, also what was asked before it came", async () => {
  const sides: ((message: unknown) => void)[] = [];
  const side = (mine: 0 | 1): PortSide => ({
    postMessage: (message) => queueMicrotask(() => sides[1 - mine]?.(message)),
    onMessage: (callback) => {
      sides[mine] = callback;
    },
  });
  const { trash, attach } = trashOverPort();
  const early = trash("/a");
  serveTrash(side(1), async (path) => {
    if (path !== "/a") throw new Error("no");
  });
  attach(side(0));
  await early;
  await assert.rejects(trash("/b"));
});
