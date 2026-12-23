import assert from "node:assert/strict";
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  createProjectScanner,
  defaultFolder,
  kindOf,
  type ProjectScannerOptions,
} from "./project-scan.js";

async function withProject(
  run: (ctx: { dir: string; put: (path: string, text?: string) => Promise<void> }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "wb-scan-"));
  const dir = join(root, "project");
  await mkdir(dir);
  const put = async (path: string, text = "x") => {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  };
  try {
    await run({ dir, put });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const scannerOf = (dir: string, options: Partial<ProjectScannerOptions> = {}) =>
  createProjectScanner({ projectDir: dir, ...options });

test("finds each kind anywhere, in folders of any name, nested and with odd names", () =>
  withProject(async ({ dir, put }) => {
    await put("work/exp1/fit.ipynb");
    await put("text/paper/main.tex");
    await put("text/paper/sections/intro.tex");
    await put("notes-viz/idea.canvas");
    await put("raw/obs.csv");
    await put("src/fit.py");
    await put("a b/ünï côde/ça va.IPYNB");
    await put("top.canvas");
    const scan = await scannerOf(dir).scan();
    assert.deepEqual(scan.files.notebook, ["a b/ünï côde/ça va.IPYNB", "work/exp1/fit.ipynb"]);
    assert.deepEqual(scan.files.manuscript, [
      "text/paper/main.tex",
      "text/paper/sections/intro.tex",
    ]);
    assert.deepEqual(scan.files.script, ["src/fit.py"]);
    assert.deepEqual(scan.files.map, ["notes-viz/idea.canvas", "top.canvas"]);
    assert.deepEqual(scan.truncated, {
      notebook: false,
      script: false,
      manuscript: false,
      map: false,
    });
  }));

test("an empty project holds nothing and the scan makes no folder", () =>
  withProject(async ({ dir }) => {
    const scan = await scannerOf(dir).scan();
    assert.deepEqual(scan.files, { notebook: [], script: [], manuscript: [], map: [] });
    const { readdirSync } = await import("node:fs");
    assert.deepEqual(readdirSync(dir), []);
  }));

test("skips hidden folders, the application's folder, node_modules, caches and generated LaTeX", () =>
  withProject(async ({ dir, put }) => {
    await put(".kinquiria/notes/a.canvas");
    await put(".git/x.ipynb");
    await put(".hidden/y.tex");
    await put("node_modules/pkg/z.ipynb");
    await put("src/__pycache__/w.ipynb");
    await put("paper/kq-generated/references.tex");
    await put(".dotfile.tex");
    await put("kept/real.ipynb");
    const scan = await scannerOf(dir).scan();
    assert.deepEqual(scan.files.notebook, ["kept/real.ipynb"]);
    assert.deepEqual(scan.files.manuscript, []);
    assert.deepEqual(scan.files.map, []);
  }));

test("does not follow symlinks to folders or files, inside or outside the project", () =>
  withProject(async ({ dir, put }) => {
    const outside = join(dir, "..", "outside");
    await mkdir(outside);
    await writeFile(join(outside, "secret.ipynb"), "{}");
    await put("real/inside.ipynb");
    await symlink(outside, join(dir, "linked-folder"));
    await symlink(join(dir, "real"), join(dir, "linked-inside"));
    await symlink(join(outside, "secret.ipynb"), join(dir, "linked-file.ipynb"));
    const scan = await scannerOf(dir).scan();
    assert.deepEqual(scan.files.notebook, ["real/inside.ipynb"]);
  }));

test("kinds are told by extension alone, case-insensitively", () => {
  assert.equal(kindOf("a/b.IPYNB"), "notebook");
  assert.equal(kindOf("main.Tex"), "manuscript");
  assert.equal(kindOf("tools/Fit.PY"), "script");
  assert.equal(kindOf("x.canvas"), "map");
  assert.equal(kindOf("data.csv"), undefined);
  assert.equal(kindOf("noextension"), undefined);
});

test("a bound reached is said: per kind, by depth and by entries read", () =>
  withProject(async ({ dir, put }) => {
    for (const name of ["a", "b", "c", "d"]) await put(`nb/${name}.ipynb`);
    await put("one.tex");
    const capped = await scannerOf(dir, { limits: { maxPerKind: 3 } }).scan();
    assert.equal(capped.files.notebook.length, 3);
    assert.deepEqual(capped.truncated, {
      notebook: true,
      script: false,
      manuscript: false,
      map: false,
    });

    await put("d1/d2/d3/deep.canvas");
    const shallow = await scannerOf(dir, { limits: { maxDepth: 2 } }).scan();
    assert.deepEqual(shallow.files.map, []);
    assert.deepEqual(shallow.truncated, {
      notebook: true,
      script: true,
      manuscript: true,
      map: true,
    });
    const deep = await scannerOf(dir, { limits: { maxDepth: 3 } }).scan();
    assert.deepEqual(deep.files.map, ["d1/d2/d3/deep.canvas"]);
    assert.equal(deep.truncated.map, false);

    const few = await scannerOf(dir, { limits: { maxEntries: 2 } }).scan();
    assert.deepEqual(few.truncated, { notebook: true, script: true, manuscript: true, map: true });
  }));

test("the shallow work comes first when a bound cuts the walk", () =>
  withProject(async ({ dir, put }) => {
    await put("a/b/c/deep.ipynb");
    await put("top.ipynb");
    const scan = await scannerOf(dir, { limits: { maxPerKind: 1 } }).scan();
    assert.deepEqual(scan.files.notebook, ["top.ipynb"]);
    assert.equal(scan.truncated.notebook, true);
  }));

test("without a watcher every scan walks; with one the answer is kept until a change could alter it", () =>
  withProject(async ({ dir, put }) => {
    await put("a.ipynb");
    const unwatched = scannerOf(dir);
    assert.equal((await unwatched.scan()).files.notebook.length, 1);
    await put("b.ipynb");
    assert.equal((await unwatched.scan()).files.notebook.length, 2);

    const watched = scannerOf(dir, { live: () => true });
    const first = await watched.scan();
    assert.equal(await watched.scan(), first, "the same scan, not a new walk");
    await put("c.ipynb");
    assert.equal((await watched.scan()).files.notebook.length, 2, "kept: nothing told it of c");
    await watched.changed(["c.ipynb"]);
    assert.equal((await watched.scan()).files.notebook.length, 3, "a new file of a kind drops it");
  }));

test("a change that cannot alter the scan keeps it: an edit, an unrelated file, a hidden path", () =>
  withProject(async ({ dir, put }) => {
    await put("a.ipynb");
    await put("data/obs.csv");
    const scanner = scannerOf(dir, { live: () => true });
    const first = await scanner.scan();
    await put("a.ipynb", "edited");
    await put("data/obs.csv", "edited");
    await scanner.changed([
      "a.ipynb",
      "data/obs.csv",
      ".kinquiria/notes/n.md",
      "node_modules/x/y.ipynb",
    ]);
    assert.equal(await scanner.scan(), first);
  }));

test("a removed file, a renamed or removed folder and a made folder drop the kept scan", () =>
  withProject(async ({ dir, put }) => {
    await put("a.ipynb");
    await put("old/inner.canvas");
    const scanner = scannerOf(dir, { live: () => true });
    assert.deepEqual((await scanner.scan()).files.map, ["old/inner.canvas"]);

    await rename(join(dir, "old"), join(dir, "new"));
    await scanner.changed(["old", "new"]);
    assert.deepEqual((await scanner.scan()).files.map, ["new/inner.canvas"]);

    await rm(join(dir, "a.ipynb"));
    await scanner.changed(["a.ipynb"]);
    assert.deepEqual((await scanner.scan()).files.notebook, []);

    await rm(join(dir, "new"), { recursive: true });
    await scanner.changed(["new"]);
    assert.deepEqual((await scanner.scan()).files.map, []);

    await put("fresh/deeper/n.ipynb");
    await scanner.changed(["fresh"]);
    assert.deepEqual((await scanner.scan()).files.notebook, ["fresh/deeper/n.ipynb"]);
  }));

test("a change that lands while a walk runs is not hidden by that walk's result", () =>
  withProject(async ({ dir, put }) => {
    await put("a.ipynb");
    const scanner = scannerOf(dir, { live: () => true });
    const running = scanner.scan();
    await put("b.ipynb");
    await scanner.changed(["b.ipynb"]);
    await running;
    assert.deepEqual((await scanner.scan()).files.notebook, ["a.ipynb", "b.ipynb"]);
  }));

test("a new notebook or map goes in the project's own location, else the default of the layout", () =>
  withProject(async ({ dir, put }) => {
    assert.equal(defaultFolder(dir, "notebooks"), "analysis");
    assert.equal(defaultFolder(dir, "maps"), "maps");
    await put(
      ".kinquiria/project.yaml",
      "schema: kinquiria.project/1\nproject:\n  title: P\nlocations:\n  notebooks:\n    path: work/runs\n    description: mine\n",
    );
    assert.equal(defaultFolder(dir, "notebooks"), "work/runs");
    assert.equal(defaultFolder(dir, "maps"), "maps");
  }));
