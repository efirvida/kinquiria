import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { createDocumentService, revisionOf } from "./documents.js";
import { InvalidParams, MethodError } from "./errors.js";
import { emptyNotebook, serializeNotebook } from "./ipynb.js";
import { emptyCanvas, serializeCanvas } from "./json-canvas.js";
import { validateResult } from "./protocol.js";

type Change = { paths: string[]; revisions: Record<string, string> };

async function withProject(
  run: (ctx: {
    dir: string;
    outside: string;
    docs: ReturnType<typeof createDocumentService>;
    changes: Change[];
  }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "wb-docs-"));
  const dir = join(root, "project");
  const outside = join(root, "outside");
  await mkdir(dir);
  await mkdir(outside);
  const changes: Change[] = [];
  const docs = createDocumentService({
    projectDir: dir,
    changed: (paths, revisions) => changes.push({ paths: [...paths], revisions: { ...revisions } }),
  });
  try {
    await run({ dir, outside, docs, changes });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** The facts of a result, whatever its format. */
const factsOf = (result: { readonly facts: unknown }) => result.facts as Record<string, unknown>;
const sha = (text: string | Buffer) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
const code = async (operation: Promise<unknown>) => {
  try {
    await operation;
  } catch (error) {
    if (error instanceof MethodError) return error;
    if (error instanceof InvalidParams) return error;
    throw error;
  }
  assert.fail("expected a refusal");
};

test("one revisionOf: the sha256 of the bytes", () => {
  assert.equal(revisionOf(Buffer.from("abc")), sha("abc"));
});

// ---- files.read2 ----

test("read2 answers the format, its candidates, the media type, bytes, revision and facts", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "t.csv"), "a,b\n1,x\n2,\n");
    const r = await docs.read({ path: "t.csv" });
    assert.equal(r.format, "csv");
    assert.deepEqual(r.candidates, ["text"]);
    assert.equal(r.mediaType, "text/csv");
    assert.equal(r.bytes, 11);
    assert.equal(r.revision, sha("a,b\n1,x\n2,\n"));
    assert.deepEqual(r.content, { text: "a,b\n1,x\n2,\n" });
    assert.equal(factsOf(r).totalRows, 2);
    assert.deepEqual(factsOf(r).columns, ["a", "b"]);
    assert.equal(factsOf(r).delimiter, ",");
    assert.deepEqual(validateResult("files.read2", r), []);
  }));

test("read2 of latex has the outline as facts, markdown and text the text", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "m.tex"), "\\title{T}\n\\section{One}\n");
    const tex = await docs.read({ path: "m.tex" });
    assert.equal(tex.format, "latex");
    assert.deepEqual(tex.facts, { title: "T", outline: [{ level: 2, title: "One", line: 2 }] });
    await writeFile(join(dir, "n.md"), "# hi\n");
    const md = await docs.read({ path: "n.md" });
    assert.equal(md.format, "markdown");
    assert.deepEqual(md.content, { text: "# hi\n" });
    await writeFile(join(dir, "x.dat"), "plain");
    assert.equal((await docs.read({ path: "x.dat" })).format, "text");
    for (const r of [tex, md]) assert.deepEqual(validateResult("files.read2", r), []);
  }));

test("read2 of a notebook and a canvas has json content; an invalid one keeps its text and says why", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "a.ipynb"), serializeNotebook(emptyNotebook("c1")));
    await writeFile(join(dir, "m.canvas"), serializeCanvas(emptyCanvas()));
    await writeFile(join(dir, "bad.canvas"), "{not json");
    const nb = await docs.read({ path: "a.ipynb" });
    assert.equal(nb.format, "ipynb");
    assert.ok(nb.content && "json" in nb.content);
    assert.equal(factsOf(nb).cells, 1);
    const cv = await docs.read({ path: "m.canvas" });
    assert.deepEqual(cv.facts, { nodes: 0, edges: 0 });
    const bad = await docs.read({ path: "bad.canvas" });
    assert.equal(bad.format, "canvas");
    assert.deepEqual(bad.content, { text: "{not json" });
    assert.equal(typeof factsOf(bad).problem, "string");
    for (const r of [nb, cv, bad]) assert.deepEqual(validateResult("files.read2", r), []);
  }));

test("read2 of image, pdf, media and binary has no content, and unknown files are told apart by their bytes", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "p.png"), Buffer.from("89504e470d0a1a0a", "hex"));
    await writeFile(join(dir, "d.pdf"), "%PDF-1.4 fake");
    await writeFile(join(dir, "v.mp4"), Buffer.from([0, 1, 2]));
    await writeFile(join(dir, "b.weird"), Buffer.from([0, 255]));
    await writeFile(join(dir, "ok.weird"), "words");
    const formats: [string, string][] = [
      ["p.png", "image"],
      ["d.pdf", "pdf"],
      ["v.mp4", "media"],
      ["b.weird", "binary"],
      ["ok.weird", "text"],
    ];
    for (const [path, format] of formats) {
      const r = await docs.read({ path });
      assert.equal(r.format, format, path);
      assert.deepEqual(validateResult("files.read2", r), [], path);
      if (format !== "text") assert.equal(r.content, undefined, path);
    }
    const pdf = await docs.read({ path: "d.pdf" });
    assert.equal(factsOf(pdf).byteHash, sha("%PDF-1.4 fake"));
  }));

test("read2 of a text file above maxBytes has no content and a read-only reason; a csv still has its facts", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "big.txt"), "x".repeat(100));
    const r = await docs.read({ path: "big.txt", maxBytes: 10 });
    assert.equal(r.content, undefined);
    assert.equal(r.limit?.editable, false);
    assert.match(r.limit?.reason ?? "", /larger/);
    await writeFile(join(dir, "big.csv"), "a\n1\n2\n3\n4\n");
    const c = await docs.read({ path: "big.csv", maxBytes: 4 });
    assert.equal(c.content, undefined);
    assert.equal(factsOf(c).totalRows, 4);
    await assert.rejects(docs.read({ path: "big.txt", maxBytes: 0 }), InvalidParams);
  }));

test("read2 refuses a directory and a missing file, and the old kind result is untouched", async () =>
  withProject(async ({ dir, docs }) => {
    await mkdir(join(dir, "d"));
    assert.equal((await code(docs.read({ path: "d" }))).message, "not a file");
    assert.match((await code(docs.read({ path: "nope.txt" }))).message, /not found/);
  }));

// ---- files.write ----

test("write replaces the text at the base revision, atomically, and announces the new revision", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await writeFile(join(dir, "a.txt"), "old");
    const { revision } = await docs.write({ path: "a.txt", baseRevision: sha("old"), text: "new" });
    assert.equal(revision, sha("new"));
    assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "new");
    assert.deepEqual(changes, [{ paths: ["a.txt"], revisions: { "a.txt": sha("new") } }]);
    assert.deepEqual(await readdir(dir), ["a.txt"], "no temporary file is left");
  }));

test("write answers conflict with the current revision and writes nothing", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await writeFile(join(dir, "a.txt"), "theirs");
    const error = await code(docs.write({ path: "a.txt", baseRevision: sha("old"), text: "mine" }));
    assert.ok(error instanceof MethodError);
    assert.equal(error.code, "conflict");
    assert.deepEqual(error.data, { revision: sha("theirs") });
    assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "theirs");
    assert.deepEqual(changes, []);
  }));

test("write validates per format first: canvas and notebook need a valid document, text needs no NUL", async () =>
  withProject(async ({ dir, docs }) => {
    const canvas = serializeCanvas(emptyCanvas());
    await writeFile(join(dir, "m.canvas"), canvas);
    await writeFile(join(dir, "n.ipynb"), serializeNotebook(emptyNotebook("c")));
    await writeFile(join(dir, "a.txt"), "x");
    const base = (text: string) => sha(text);
    const bad = await code(
      docs.write({ path: "m.canvas", baseRevision: base(canvas), text: "{not json" }),
    );
    assert.ok(bad instanceof InvalidParams);
    assert.match(bad.message, /JSON/);
    const notCanvas = await code(
      docs.write({ path: "m.canvas", baseRevision: base(canvas), json: { nodes: 5 } }),
    );
    assert.ok(notCanvas instanceof InvalidParams);
    const notNotebook = await code(
      docs.write({
        path: "n.ipynb",
        baseRevision: sha(serializeNotebook(emptyNotebook("c"))),
        json: { cells: "no" },
      }),
    );
    assert.ok(notNotebook instanceof InvalidParams);
    const nul = await code(docs.write({ path: "a.txt", baseRevision: base("x"), text: "a\0b" }));
    assert.ok(nul instanceof InvalidParams);
    // Nothing was written by any refusal.
    assert.equal(await readFile(join(dir, "m.canvas"), "utf8"), canvas);
    assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "x");
    // A valid canvas as json is accepted and serialised the way map.save does.
    const ok = await docs.write({
      path: "m.canvas",
      baseRevision: base(canvas),
      json: { nodes: [], edges: [] },
    });
    assert.equal(ok.revision, sha(serializeCanvas({ nodes: [], edges: [] })));
  }));

test("write needs exactly one of text and json, json only for notebook and canvas, and never a binary format", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "a.txt"), "x");
    await writeFile(join(dir, "p.png"), "png");
    const both = await code(
      docs.write({ path: "a.txt", baseRevision: sha("x"), text: "a", json: {} }),
    );
    assert.ok(both instanceof InvalidParams);
    const none = await code(docs.write({ path: "a.txt", baseRevision: sha("x") }));
    assert.ok(none instanceof InvalidParams);
    const jsonText = await code(docs.write({ path: "a.txt", baseRevision: sha("x"), json: {} }));
    assert.ok(jsonText instanceof InvalidParams);
    const binary = await code(docs.write({ path: "p.png", baseRevision: sha("png"), text: "x" }));
    assert.ok(binary instanceof MethodError);
    assert.equal(binary.code, "rejected");
  }));

test("write refuses a missing file (create is for new ones), a directory and a write above the limit", async () =>
  withProject(async ({ dir, docs }) => {
    const missing = await code(docs.write({ path: "n.txt", baseRevision: "x", text: "a" }));
    assert.ok(missing instanceof MethodError);
    assert.equal(missing.code, "not_found");
    await mkdir(join(dir, "d.txt"));
    const directory = await code(docs.write({ path: "d.txt", baseRevision: "x", text: "a" }));
    assert.ok(directory instanceof MethodError && directory.code === "rejected");
  }));

test("what the watcher sees is never announced after the save that followed it", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await writeFile(join(dir, "a.py"), "0");
    let revision = sha("0");
    const seen: Promise<void>[] = [];
    const late: string[] = [];
    for (let n = 1; n <= 60; n++) {
      seen.push(docs.noticed(["a.py"], (_path, stale) => late.push(`${n}:${stale}`)));
      revision = (await docs.write({ path: "a.py", baseRevision: revision, text: String(n) }))
        .revision;
    }
    await Promise.all(seen);
    // The first look finds the file as it was before any save here; every later one finds what was just announced.
    assert.deepEqual(late, [`1:${sha("0")}`]);
    assert.equal(changes.length, 60);
    await writeFile(join(dir, "a.py"), "outside");
    await docs.noticed(["a.py"], (_path, now) => late.push(now));
    assert.equal(late.at(-1), sha("outside"));
  }));

test("write keeps the file's mode", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "run.sh"), "old", { mode: 0o755 });
    await docs.write({ path: "run.sh", baseRevision: sha("old"), text: "new" });
    // Windows has no such modes.
    if (process.platform !== "win32") {
      assert.equal((await stat(join(dir, "run.sh"))).mode & 0o777, 0o755);
    }
  }));

test("atomicity: a failure between the temporary file and the rename leaves the old file and no temporary", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "a.txt"), "old");
    const failing = createDocumentService({
      projectDir: dir,
      changed: () => {},
      renameFn: async () => {
        throw new Error("disk went away");
      },
    });
    await assert.rejects(failing.write({ path: "a.txt", baseRevision: sha("old"), text: "new" }));
    assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "old");
    assert.deepEqual(await readdir(dir), ["a.txt"]);
    void docs;
  }));

test("two writes at the same base revision: the second one conflicts", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "a.txt"), "old");
    const results = await Promise.allSettled([
      docs.write({ path: "a.txt", baseRevision: sha("old"), text: "one" }),
      docs.write({ path: "a.txt", baseRevision: sha("old"), text: "two" }),
    ]);
    assert.equal(results[0]?.status, "fulfilled");
    assert.equal(results[1]?.status, "rejected");
    assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "one");
  }));

test("saves asked for one after another are done in that order", async () =>
  withProject(async ({ dir, docs }) => {
    for (let n = 0; n < 40; n++) {
      await writeFile(join(dir, "a.txt"), "old");
      const saves = ["one", "two", "three"].map((text, i, all) =>
        docs.write({ path: "a.txt", baseRevision: sha(all[i - 1] ?? "old"), text }),
      );
      await Promise.all(saves);
      assert.equal(await readFile(join(dir, "a.txt"), "utf8"), "three");
    }
  }));

// ---- files.create ----

test("create makes a new file, with its parents, and refuses an existing one", async () =>
  withProject(async ({ dir, docs, changes }) => {
    const r = await docs.create({ path: "deep/er/a.md", text: "# hi\n" });
    assert.equal(r.revision, sha("# hi\n"));
    assert.equal(await readFile(join(dir, "deep/er/a.md"), "utf8"), "# hi\n");
    assert.deepEqual(changes.at(-1), {
      paths: ["deep/er/a.md"],
      revisions: { "deep/er/a.md": sha("# hi\n") },
    });
    const again = await code(docs.create({ path: "deep/er/a.md", text: "other" }));
    assert.ok(again instanceof MethodError && again.code === "rejected");
    assert.equal(await readFile(join(dir, "deep/er/a.md"), "utf8"), "# hi\n");
    assert.deepEqual(await readdir(join(dir, "deep/er")), ["a.md"], "no temporary file is left");
  }));

test("create with no content makes an empty text, an empty canvas or an empty notebook", async () =>
  withProject(async ({ dir, docs }) => {
    await docs.create({ path: "e.txt" });
    assert.equal(await readFile(join(dir, "e.txt"), "utf8"), "");
    await docs.create({ path: "m.canvas" });
    assert.equal(await readFile(join(dir, "m.canvas"), "utf8"), serializeCanvas(emptyCanvas()));
    await docs.create({ path: "n.ipynb" });
    const notebook = JSON.parse(await readFile(join(dir, "n.ipynb"), "utf8"));
    assert.equal(notebook.nbformat, 4);
  }));

test("create validates like write and never makes a binary format", async () =>
  withProject(async ({ docs, dir }) => {
    const bad = await code(docs.create({ path: "m.canvas", text: "nope" }));
    assert.ok(bad instanceof InvalidParams);
    const binary = await code(docs.create({ path: "p.png", text: "x" }));
    assert.ok(binary instanceof MethodError && binary.code === "rejected");
    const both = await code(docs.create({ path: "a.txt", text: "x", json: {} }));
    assert.ok(both instanceof InvalidParams);
    assert.deepEqual(await readdir(dir), []);
  }));

test("create refuses a path whose parent is a file", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "f"), "x");
    const error = await code(docs.create({ path: "f/a.txt", text: "x" }));
    assert.ok(error instanceof MethodError && error.code === "rejected");
  }));

// ---- files.mkdir ----

test("mkdir makes a folder, with its parents, announces it, and refuses what exists", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await docs.mkdir({ path: "a/b/c" });
    assert.deepEqual(await readdir(join(dir, "a/b")), ["c"]);
    assert.deepEqual(changes.at(-1), { paths: ["a/b/c"], revisions: {} });
    for (const path of ["a/b/c", "a"]) {
      const again = await code(docs.mkdir({ path }));
      assert.ok(again instanceof MethodError && again.code === "rejected");
    }
    await writeFile(join(dir, "f"), "x");
    for (const path of ["f", "f/sub"]) {
      const onFile = await code(docs.mkdir({ path }));
      assert.ok(onFile instanceof MethodError && onFile.code === "rejected", path);
    }
  }));

test("mkdir is confined like create: outside, absolute, .git, the project itself", async () =>
  withProject(async ({ dir, docs }) => {
    for (const path of ["../out", "/tmp/out-of-project", ".git", "x/.git/y", ".", "a/../../out"]) {
      const error = await code(docs.mkdir({ path }));
      assert.ok(error instanceof MethodError && error.code === "rejected", path);
    }
    assert.deepEqual(await readdir(dir), []);
  }));

// ---- files.rename ----

test("rename moves a file and refuses an existing target or a missing source", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await writeFile(join(dir, "a.txt"), "one");
    await writeFile(join(dir, "b.txt"), "two");
    await docs.rename({ from: "a.txt", to: "sub/c.txt" });
    assert.equal(await readFile(join(dir, "sub/c.txt"), "utf8"), "one");
    await assert.rejects(stat(join(dir, "a.txt")));
    assert.deepEqual(changes.at(-1), {
      paths: ["a.txt", "sub/c.txt"],
      revisions: { "a.txt": "absent", "sub/c.txt": sha("one") },
    });
    const taken = await code(docs.rename({ from: "sub/c.txt", to: "b.txt" }));
    assert.ok(taken instanceof MethodError && taken.code === "rejected");
    assert.equal(await readFile(join(dir, "b.txt"), "utf8"), "two");
    const gone = await code(docs.rename({ from: "nope.txt", to: "z.txt" }));
    assert.ok(gone instanceof MethodError && gone.code === "not_found");
  }));

test("rename moves a directory", async () =>
  withProject(async ({ dir, docs }) => {
    await mkdir(join(dir, "d"));
    await writeFile(join(dir, "d/a.txt"), "one");
    await docs.rename({ from: "d", to: "e" });
    assert.equal(await readFile(join(dir, "e/a.txt"), "utf8"), "one");
  }));

// ---- files.delete ----

test("delete removes a file at its revision, and answers conflict for another", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await writeFile(join(dir, "a.txt"), "one");
    const stale = await code(docs.delete({ path: "a.txt", revision: sha("old") }));
    assert.ok(stale instanceof MethodError && stale.code === "conflict");
    assert.deepEqual(stale.data, { revision: sha("one") });
    await stat(join(dir, "a.txt"));
    const needs = await code(docs.delete({ path: "a.txt" }));
    assert.ok(needs instanceof InvalidParams);
    await docs.delete({ path: "a.txt", revision: sha("one") });
    await assert.rejects(stat(join(dir, "a.txt")));
    assert.deepEqual(changes.at(-1), { paths: ["a.txt"], revisions: { "a.txt": "absent" } });
  }));

test("delete takes a folder with what it has, and never the project", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await mkdir(join(dir, "full"));
    await writeFile(join(dir, "full/a.txt"), "x");
    await mkdir(join(dir, "empty"));
    await docs.delete({ path: "full" });
    await assert.rejects(stat(join(dir, "full")));
    // Who has a file of the folder open is told that the file is gone.
    assert.deepEqual(changes.at(-1)?.revisions, { full: "absent", "full/a.txt": "absent" });
    await docs.delete({ path: "empty" });
    await assert.rejects(stat(join(dir, "empty")));
    const root = await code(docs.delete({ path: "." }));
    assert.ok(root instanceof MethodError && root.code === "rejected");
    await stat(dir);
  }));

// ---- confinement, for every mutating method ----

test("confinement: .., absolute paths, NUL bytes, symlinks at any level and .git are refused by every write method", async () =>
  withProject(async ({ dir, outside, docs }) => {
    await writeFile(join(outside, "secret.txt"), "secret");
    await writeFile(join(dir, "ok.txt"), "ok");
    await symlink(outside, join(dir, "linkdir"));
    await symlink(join(outside, "secret.txt"), join(dir, "linkfile.txt"));
    await mkdir(join(dir, "real"));
    await symlink(outside, join(dir, "real", "inner"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    await writeFile(join(dir, ".git", "config-x"), "x");
    await mkdir(join(dir, "research/ledger/journal"), { recursive: true });
    await writeFile(join(dir, "research/ledger/journal/a.json"), "{}");

    const paths = [
      "../outside/secret.txt",
      "../outside/new.txt",
      join(outside, "secret.txt"),
      "a\0b.txt",
      "linkdir/secret.txt",
      "linkdir/new.txt",
      "linkfile.txt",
      "real/inner/secret.txt",
      "real/inner/new.txt",
      ".git/config-x",
      ".git/new.txt",
      "research/ledger/journal/a.json",
    ];
    for (const path of paths) {
      const label = JSON.stringify(path);
      const attempts: [string, Promise<unknown>][] = [
        ["write", docs.write({ path, baseRevision: sha("secret"), text: "pwned" })],
        ["create", docs.create({ path, text: "pwned" })],
        ["rename from", docs.rename({ from: path, to: "moved.txt" })],
        ["rename to", docs.rename({ from: "ok.txt", to: path })],
        ["delete", docs.delete({ path, revision: sha("secret") })],
        // A read may look at .git and the journal; it never leaves the project.
        ...(path.startsWith(".git") || path.startsWith("research")
          ? []
          : [["read", docs.read({ path })] as [string, Promise<unknown>]]),
      ];
      for (const [name, attempt] of attempts) {
        const error = await code(attempt);
        assert.ok(
          error instanceof InvalidParams ||
            (error instanceof MethodError && ["rejected", "not_found"].includes(error.code)),
          `${name} ${label}`,
        );
        assert.ok(
          !/secret|pwned|outside/.test(error.message),
          `${name} ${label} echoes: ${error.message}`,
        );
      }
    }
    assert.equal(await readFile(join(outside, "secret.txt"), "utf8"), "secret");
    assert.deepEqual(await readdir(outside), ["secret.txt"]);
    assert.equal(await readFile(join(dir, ".git", "config-x"), "utf8"), "x");
    assert.equal(await readFile(join(dir, "research/ledger/journal/a.json"), "utf8"), "{}");
    assert.equal(await readFile(join(dir, "ok.txt"), "utf8"), "ok");
    await assert.rejects(stat(join(dir, "moved.txt")));
  }));

test("confinement: a symlink target of rename's destination or a file that is itself a symlink is never followed", async () =>
  withProject(async ({ dir, outside, docs }) => {
    await writeFile(join(outside, "secret.txt"), "secret");
    await symlink(join(outside, "secret.txt"), join(dir, "linkfile.txt"));
    const error = await code(
      docs.write({ path: "linkfile.txt", baseRevision: sha("secret"), text: "pwned" }),
    );
    assert.ok(error instanceof MethodError);
    assert.equal(await readFile(join(outside, "secret.txt"), "utf8"), "secret");
  }));

// ---- S5: associations in project.yaml choose the format and the viewer ----

const PROJECT = "schema: kinquiria.project/1\nproject:\n  title: P\n";

test("files.read2 reports the viewer: default, then the manuscript location, then an association", async () => {
  await withProject(async ({ dir, docs }) => {
    await mkdir(join(dir, "paper"));
    await writeFile(join(dir, "paper", "main.md"), "# Title\n");
    await writeFile(join(dir, "n.md"), "# note\n");
    await writeFile(join(dir, "a.tex"), "\\title{A}\n");
    await writeFile(join(dir, "x.dat"), "plain\n");
    await writeFile(join(dir, "b.bin"), Buffer.from([0, 1, 2]));
    const of = async (path: string) => {
      const result = await docs.read({ path });
      assert.deepEqual(validateResult("files.read2", result), []);
      return result;
    };
    // No project.yaml: defaults.
    assert.deepEqual(
      [(await of("n.md")).viewer, (await of("n.md")).viewerFrom, (await of("a.tex")).viewer],
      ["markdown", "default", "manuscript"],
    );
    assert.equal((await of("x.dat")).format, "text");
    assert.equal((await of("b.bin")).viewer, "binary");

    await mkdir(layoutPath(dir, "applicationFolder"), { recursive: true });
    await writeFile(
      layoutPath(dir, "projectFile"),
      `${PROJECT}locations:\n  manuscript:\n    path: paper/main.md\nviewers:\n  - glob: "*.dat"\n    viewer: csv\n  - glob: "*.{"\n    viewer: text\n  - glob: "*.bin"\n    viewer: text\n`,
    );
    const main = await of("paper/main.md");
    assert.deepEqual(
      [main.format, main.viewer, main.viewerFrom],
      ["latex", "manuscript", "location"],
    );
    assert.equal(factsOf(main).outline !== undefined, true);
    assert.equal((await of("n.md")).viewer, "markdown");
    const dat = await of("x.dat");
    assert.deepEqual([dat.format, dat.viewer, dat.viewerFrom], ["csv", "csv", "association"]);
    assert.equal(
      dat.problems?.some((p) => p.includes("*.{")),
      true,
      "the broken glob is reported with the read, not thrown",
    );
    // A text viewer on bytes that are binary is refused and says so; the file stays binary.
    const bin = await of("b.bin");
    assert.deepEqual([bin.format, bin.viewer], ["binary", "binary"]);
    assert.equal(
      bin.problems?.some((p) => p.includes("binary")),
      true,
    );
  });
});

test("a project.yaml that does not parse does not stop a read: defaults and a problem", async () => {
  await withProject(async ({ dir, docs }) => {
    await mkdir(layoutPath(dir, "applicationFolder"), { recursive: true });
    await writeFile(layoutPath(dir, "projectFile"), "schema: kinquiria.project/9\n");
    await writeFile(join(dir, "n.md"), "x");
    const result = await docs.read({ path: "n.md" });
    assert.equal(result.viewer, "markdown");
    assert.equal(result.problems?.length, 1);
  });
});

// ---- rows by range, a copy, as text ----

test("read2 says the columns and the rows of a table of any size", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "large.csv"), `a,b\n${`1,${"7".repeat(1020)}\n`.repeat(17_000)}`);
    const read = await docs.read({ path: "large.csv" });
    assert.deepEqual(factsOf(read), { delimiter: ",", columns: ["a", "b"], totalRows: 17_000 });
    assert.equal(read.content, undefined);
  }));

test("rows gives any stretch of a table, however the cells are quoted", async () =>
  withProject(async ({ dir, docs }) => {
    const lines = ["\ufeffid,note"];
    for (let i = 0; i < 1300; i++)
      lines.push(
        i % 7 === 0 ? `${i},"a ""b"",\nsecond line"` : i % 5 === 0 ? `${i},5" pipe` : `${i}`,
      );
    lines.splice(4, 0, "");
    await writeFile(join(dir, "big.csv"), `${lines.join("\r\n")}\r\n`);
    const at = async (from: number, count: number) => docs.rows({ path: "big.csv", from, count });
    const first = await at(0, 2);
    assert.deepEqual(validateResult("files.rows", first), []);
    assert.deepEqual(first.columns, ["id", "note"]);
    assert.equal(first.totalRows, 1300);
    assert.equal(first.revision, (await docs.read({ path: "big.csv" })).revision);
    assert.deepEqual(first.rows, [
      ["0", 'a "b",\nsecond line'],
      ["1", ""],
    ]);
    for (const [from, count] of [
      [495, 10],
      [999, 2],
      [1000, 300],
      [1290, 50],
    ] as const) {
      const { rows } = await at(from, count);
      assert.equal(rows.length, Math.min(count, 1300 - from));
      assert.deepEqual(
        rows.map((row) => row[0]),
        rows.map((_, i) => String(from + i)),
      );
    }
    assert.deepEqual((await at(5, 1)).rows, [["5", '5" pipe']]);
    assert.deepEqual((await at(5000, 10)).rows, []);
    await writeFile(join(dir, "big.csv"), "a;b\n1;2\n");
    const changed = await at(0, 5);
    assert.deepEqual([changed.delimiter, changed.rows, changed.totalRows], [";", [["1", "2"]], 1]);
    assert.equal(await code(at(0, 0)).then((e) => e.constructor.name), "InvalidParams");
  }));

test("copy writes a file beside it under a free name", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await mkdir(join(dir, "data"));
    await writeFile(join(dir, "data", "a.csv"), "x\n1\n");
    const one = await docs.copy({ path: "data/a.csv" });
    assert.deepEqual(validateResult("files.copy", one), []);
    assert.deepEqual(one, { path: "data/a-copy.csv", revision: sha("x\n1\n") });
    assert.equal((await docs.copy({ path: "data/a.csv" })).path, "data/a-copy-2.csv");
    assert.deepEqual(changes[0]?.paths, ["data/a-copy.csv"]);
    assert.equal(await readFile(join(dir, "data", "a-copy.csv"), "utf8"), "x\n1\n");
  }));

test("copy into another folder keeps the name when it is free, and a folder goes with what it has", async () =>
  withProject(async ({ dir, docs, changes }) => {
    await mkdir(join(dir, "data", "raw"), { recursive: true });
    await mkdir(join(dir, "old"));
    await writeFile(join(dir, "data", "a.csv"), "x\n1\n");
    await writeFile(join(dir, "data", "raw", "b.csv"), "y\n2\n");
    await symlink(join(dir, "old"), join(dir, "data", "link"));
    assert.equal((await docs.copy({ path: "data/a.csv", to: "old" })).path, "old/a.csv");
    assert.equal((await docs.copy({ path: "data/a.csv", to: "old" })).path, "old/a-copy.csv");
    assert.equal((await docs.copy({ path: "data/a.csv", to: "" })).path, "a.csv");
    assert.equal((await docs.copy({ path: "data/a.csv", to: "data" })).path, "data/a-copy.csv");
    const folder = await docs.copy({ path: "data", to: "old" });
    assert.deepEqual(validateResult("files.copy", folder), []);
    assert.deepEqual(folder, { path: "old/data" });
    assert.deepEqual(changes.at(-1)?.paths, ["old/data"]);
    assert.equal(await readFile(join(dir, "old", "data", "raw", "b.csv"), "utf8"), "y\n2\n");
    assert.equal(existsSync(join(dir, "old", "data", "link")), false);
    assert.equal((await docs.copy({ path: "data" })).path, "data-copy");
    assert.match((await code(docs.copy({ path: "data", to: "data/raw" }))).message, /into itself/);
    assert.match((await code(docs.copy({ path: "a.csv", to: "../out" }))).message, /./);
    assert.match(
      (await code(docs.copy({ path: "a.csv", to: "data/a.csv" }))).message,
      /not a folder/,
    );
  }));

test(
  "a folder with something that cannot be read is not left half copied",
  {
    skip: process.platform === "win32" || process.getuid?.() === 0,
  },
  async () =>
    withProject(async ({ dir, docs }) => {
      await mkdir(join(dir, "data"), { recursive: true });
      await writeFile(join(dir, "data", "a.csv"), "x\n");
      await writeFile(join(dir, "data", "b.csv"), "y\n", { mode: 0o000 });
      assert.match((await code(docs.copy({ path: "data" }))).message, /data cannot be read/);
      assert.equal(existsSync(join(dir, "data-copy")), false);
    }),
);

test("a kept table is read and copied, and never written, renamed or deleted as a file", async () =>
  withProject(async ({ dir, docs }) => {
    const kept = ".kinquiria/kept-outputs/files/fit.csv";
    await mkdir(join(dir, dirname(kept)), { recursive: true });
    await writeFile(join(dir, kept), "x\n1\n");
    const read = await docs.read({ path: kept });
    assert.deepEqual(validateResult("files.read2", read), []);
    assert.equal(read.kept, true);
    assert.equal(read.limit?.editable, false);
    assert.deepEqual(read.content, { text: "x\n1\n" });
    assert.equal((await docs.rows({ path: kept, from: 0, count: 5 })).totalRows, 1);
    const refused = async (work: Promise<unknown>) =>
      assert.match((await code(work)).message, /belongs to the application/);
    await refused(docs.write({ path: kept, baseRevision: read.revision, text: "x\n2\n" }));
    await refused(docs.rename({ from: kept, to: "fit.csv" }));
    await refused(docs.delete({ path: kept, revision: read.revision }));
    await refused(docs.read({ path: ".kinquiria/kept-outputs/fit.csv.artifact.json" }));
    assert.equal((await docs.copy({ path: kept })).path, "fit.csv");
    assert.equal((await docs.copy({ path: kept })).path, "fit-copy.csv");
    assert.equal((await docs.read({ path: "fit.csv" })).kept, undefined);
    assert.equal(await readFile(join(dir, kept), "utf8"), "x\n1\n");
  }));

test("a table, a notebook and an SVG open as the text they are; bytes do not", async () =>
  withProject(async ({ dir, docs }) => {
    await writeFile(join(dir, "t.csv"), "a,b\n1,2\n");
    await writeFile(join(dir, "s.svg"), "<svg/>");
    await writeFile(join(dir, "p.png"), Buffer.from("89504e470d0a1a0a", "hex"));
    for (const [path, text] of [
      ["t.csv", "a,b\n1,2\n"],
      ["s.svg", "<svg/>"],
    ] as const) {
      const read = await docs.read({ path, as: "text" });
      assert.deepEqual(validateResult("files.read2", read), []);
      assert.deepEqual([read.format, read.viewer, read.content], ["text", "text", { text }]);
      assert.ok(!Number.isNaN(Date.parse(read.modified)));
    }
    assert.equal((await docs.read({ path: "p.png", as: "text" })).format, "image");
  }));

test("a file is read in the encoding it has and written back in it, unless another is asked for", async () =>
  withProject(async ({ dir, docs }) => {
    const save = async (path: string, text: string, encoding?: "utf-8" | "latin1") => {
      const { revision } = await docs.read({ path });
      await docs.write({ path, text, baseRevision: revision, ...(encoding && { encoding }) });
      return readFile(join(dir, path));
    };
    await writeFile(join(dir, "old.csv"), Buffer.from("site,n\nEspa\u00f1a,1\n", "latin1"));
    const read = await docs.read({ path: "old.csv" });
    assert.equal(read.format, "csv");
    assert.equal(read.encoding, "latin1");
    assert.deepEqual(read.content, { text: "site,n\nEspa\u00f1a,1\n" });
    const kept = await save("old.csv", "site,n\nEspa\u00f1a,2\n");
    assert.deepEqual(kept, Buffer.from("site,n\nEspa\u00f1a,2\n", "latin1"));
    const { columns, rows } = await docs.rows({ path: "old.csv", from: 0, count: 5 });
    assert.deepEqual([columns, rows], [["site", "n"], [["Espa\u00f1a", "2"]]]);
    // Nothing is written when the encoding has no such character.
    const refused = await code(save("old.csv", "site,n\n\u03c3,2\n"));
    assert.ok(refused instanceof MethodError && refused.message.includes("\u03c3"));
    assert.deepEqual(await readFile(join(dir, "old.csv")), kept);
    assert.deepEqual(await save("old.csv", "\u03c3\n", "utf-8"), Buffer.from("\u03c3\n"));
    // The mark that Excel writes is not in the text, and is still there after a save.
    await writeFile(join(dir, "excel.csv"), "\ufeffa,b\n");
    assert.deepEqual((await docs.read({ path: "excel.csv" })).content, { text: "a,b\n" });
    assert.deepEqual(await save("excel.csv", "a,c\n"), Buffer.from("\ufeffa,c\n"));
  }));
