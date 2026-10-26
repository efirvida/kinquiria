import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import type { watch as fsWatch } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { InvalidParams, MethodError } from "./errors.js";
import { createFilesService, WATCH_DEBOUNCE_MS } from "./files.js";
import type { Methods } from "./methods.js";
import { validateEvent, validateResult } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";

type Entries = Methods["files.tree"]["result"]["entries"];

async function withProject(
  run: (ctx: {
    dir: string;
    outside: string;
    files: ReturnType<typeof createFilesService>;
    changes: string[][];
  }) => Promise<void>,
  options: { watch?: boolean; watchFn?: typeof fsWatch } = {},
) {
  const root = await mkdtemp(join(tmpdir(), "wb-files-"));
  const dir = join(root, "project");
  const outside = join(root, "outside");
  await mkdir(dir);
  await mkdir(outside);
  const changes: string[][] = [];
  const files = createFilesService({
    projectDir: dir,
    watch: options.watch ?? false,
    ...(options.watchFn === undefined ? {} : { watchFn: options.watchFn }),
    changed: (paths) => changes.push([...paths]),
  });
  try {
    await run({ dir, outside, files, changes });
  } finally {
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
}

const names = (entries: Entries) => entries.map((e) => e.name);
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof InvalidParams) return "invalid_params";
    return error instanceof MethodError ? error.code : "other";
  }
  return "none";
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.org", "-c", "commit.gpgsign=false", ...args],
    { cwd, stdio: "pipe" },
  );
const gitAvailable = (() => {
  try {
    execFileSync("git", ["--version"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
})();

test("tree lists one level, directories first, then names in order, with sizes for files", () =>
  withProject(async ({ dir, files }) => {
    await mkdir(join(dir, "data"));
    await mkdir(join(dir, "Zeta"));
    await writeFile(join(dir, "b.md"), "bb");
    await writeFile(join(dir, "a.txt"), "a");
    await writeFile(join(dir, "data", "deep.csv"), "x\n1\n");
    const root = await files.tree({});
    assert.deepEqual(
      root.entries.map((e) => [e.path, e.kind, e.size]),
      [
        ["Zeta", "dir", undefined],
        ["data", "dir", undefined],
        ["a.txt", "file", 1],
        ["b.md", "file", 2],
      ],
    );
    assert.equal(root.vcs, "none");
    assert.deepEqual(validateResult("files.tree", root), []);
    const sub = await files.tree({ dir: "data" });
    assert.deepEqual(
      sub.entries.map((e) => e.path),
      ["data/deep.csv"],
    );
  }));

test("hidden entries and node_modules are omitted unless includeHidden is set", () =>
  withProject(async ({ dir, files }) => {
    await mkdir(join(dir, ".git"));
    await mkdir(join(dir, "node_modules"));
    await writeFile(join(dir, ".env"), "k=v");
    await writeFile(join(dir, "shown.md"), "x");
    assert.deepEqual(names((await files.tree({})).entries), ["shown.md"]);
    assert.deepEqual(names((await files.tree({ includeHidden: true })).entries), [
      ".git",
      "node_modules",
      ".env",
      "shown.md",
    ]);
  }));

test("tree refuses a directory outside the project, a dotdot path and a symlinked directory", () =>
  withProject(async ({ dir, outside, files }) => {
    await writeFile(join(outside, "secret.txt"), "s");
    await symlink(outside, join(dir, "link"));
    assert.equal(await code(files.tree({ dir: ".." })), "rejected");
    assert.equal(await code(files.tree({ dir: outside })), "rejected");
    assert.equal(await code(files.tree({ dir: "link" })), "rejected");
    assert.equal(await code(files.tree({ dir: "link/sub" })), "rejected");
    assert.equal(await code(files.tree({ dir: "missing" })), "not_found");
    await writeFile(join(dir, "plain.txt"), "p");
    assert.equal(await code(files.tree({ dir: "plain.txt" })), "rejected");
  }));

test("tree does not list symlinks, so none can be followed from the view", () =>
  withProject(async ({ dir, outside, files }) => {
    await writeFile(join(outside, "secret.txt"), "s");
    await writeFile(join(dir, "real.txt"), "r");
    await symlink(join(outside, "secret.txt"), join(dir, "to-file"));
    await symlink(outside, join(dir, "to-dir"));
    assert.deepEqual(names((await files.tree({})).entries), ["real.txt"]);
  }));

test("a non-git directory has no status and says vcs none", () =>
  withProject(async ({ dir, files }) => {
    await writeFile(join(dir, "a.md"), "a");
    const result = await files.tree({});
    assert.equal(result.vcs, "none");
    assert.ok(result.entries.every((e) => e.status === undefined));
  }));

test(
  "git status marks modified and new files, and the directories that contain them",
  {
    skip: !gitAvailable && "git is not installed",
  },
  () =>
    withProject(async ({ dir, files }) => {
      git(dir, "init", "-q");
      await mkdir(join(dir, "src"));
      await mkdir(join(dir, "clean"));
      await writeFile(join(dir, "src", "kept.md"), "1");
      await writeFile(join(dir, "src", "edited.md"), "1");
      await writeFile(join(dir, "clean", "same.md"), "1");
      await writeFile(join(dir, "top.md"), "1");
      git(dir, "add", ".");
      git(dir, "commit", "-q", "-m", "init");
      await writeFile(join(dir, "src", "edited.md"), "2");
      await writeFile(join(dir, "src", "fresh.md"), "3");
      await mkdir(join(dir, "brand-new"));
      await writeFile(join(dir, "brand-new", "x.md"), "4");
      await writeFile(join(dir, "loose.md"), "5");

      const root = await files.tree({});
      assert.equal(root.vcs, "git");
      const status = Object.fromEntries(root.entries.map((e) => [e.name, e.status]));
      assert.deepEqual(status, {
        "brand-new": "new",
        clean: undefined,
        src: "modified",
        "loose.md": "new",
        "top.md": undefined,
      });
      const src = await files.tree({ dir: "src" });
      assert.deepEqual(Object.fromEntries(src.entries.map((e) => [e.name, e.status])), {
        "edited.md": "modified",
        "fresh.md": "new",
        "kept.md": undefined,
      });
      const fresh = await files.tree({ dir: "brand-new" });
      assert.deepEqual(
        fresh.entries.map((e) => [e.name, e.status]),
        [["x.md", "new"]],
      );
      assert.deepEqual(validateResult("files.tree", src), []);
    }),
);

test(
  "a project inside a larger repository reports paths relative to the project",
  {
    skip: !gitAvailable && "git is not installed",
  },
  () =>
    withProject(async ({ dir }) => {
      git(dir, "init", "-q");
      await mkdir(join(dir, "inner"));
      await writeFile(join(dir, "inner", "a.md"), "1");
      await writeFile(join(dir, "outer.md"), "1");
      git(dir, "add", ".");
      git(dir, "commit", "-q", "-m", "init");
      await writeFile(join(dir, "inner", "a.md"), "2");
      await writeFile(join(dir, "outer.md"), "2");
      const nested = createFilesService({
        projectDir: join(dir, "inner"),
        watch: false,
        changed: () => undefined,
      });
      try {
        const result = await nested.tree({});
        assert.equal(result.vcs, "git");
        assert.deepEqual(
          result.entries.map((e) => [e.name, e.status]),
          [["a.md", "modified"]],
        );
      } finally {
        await nested.close();
      }
    }),
);

test("text, markdown, tex, bib and json read as text with the truncated flag", () =>
  withProject(async ({ dir, files }) => {
    for (const name of ["n.md", "p.tex", "r.bib", "d.json", "plain.txt", "Makefile"])
      await writeFile(join(dir, name), `héllo ${name}`);
    for (const name of ["n.md", "p.tex", "r.bib", "d.json", "plain.txt", "Makefile"]) {
      const result = await files.read({ path: name });
      assert.deepEqual(result, { kind: "text", text: `héllo ${name}`, truncated: false }, name);
      assert.deepEqual(validateResult("files.read", result), []);
    }
    assert.deepEqual(await files.read({ path: "n.md", maxBytes: 2 }), {
      kind: "text",
      text: "h",
      truncated: true,
    });
    await writeFile(join(dir, "big.txt"), "x".repeat(600 * 1024));
    const big = await files.read({ path: "big.txt" });
    assert.ok(big.kind === "text" && big.truncated && big.text.length === 512 * 1024);
    await writeFile(join(dir, "empty.txt"), "");
    assert.deepEqual(await files.read({ path: "empty.txt" }), {
      kind: "text",
      text: "",
      truncated: false,
    });
  }));

test("csv and tsv read as a table with a column summary and a 500 row cap", () =>
  withProject(async ({ dir, files }) => {
    await writeFile(join(dir, "t.csv"), 'id,label,score\n1,"a, b",2.5\n2,c,\n3,c,4\n');
    const result = await files.read({ path: "t.csv" });
    assert.deepEqual(result, {
      kind: "csv",
      columns: ["id", "label", "score"],
      rows: [
        ["1", "a, b", "2.5"],
        ["2", "c", ""],
        ["3", "c", "4"],
      ],
      totalRows: 3,
      summary: [
        { type: "number", count: 3, missing: 0, min: 1, max: 3, mean: 2, median: 2 },
        {
          type: "text",
          count: 3,
          missing: 0,
          distinct: 2,
          top: [
            ["c", 2],
            ["a, b", 1],
          ],
        },
        { type: "number", count: 2, missing: 1, min: 2.5, max: 4, mean: 3.25, median: 3.25 },
      ],
    });
    assert.deepEqual(validateResult("files.read", result), []);

    await writeFile(join(dir, "t.tsv"), "a\tb\n1\tx y\n");
    const tsv = await files.read({ path: "t.tsv" });
    assert.ok(tsv.kind === "csv");
    assert.deepEqual(tsv.columns, ["a", "b"]);

    const lines = ["n"];
    for (let i = 1; i <= 750; i++) lines.push(String(i));
    await writeFile(join(dir, "long.csv"), `${lines.join("\n")}\n`);
    const long = await files.read({ path: "long.csv" });
    assert.ok(long.kind === "csv");
    assert.equal(long.rows.length, 500);
    assert.equal(long.totalRows, 750);
    assert.deepEqual(long.summary[0], {
      type: "number",
      count: 750,
      missing: 0,
      min: 1,
      max: 750,
      mean: 375.5,
      median: 375.5,
    });
  }));

test("ragged csv rows are padded or cut to the header width", () =>
  withProject(async ({ dir, files }) => {
    await writeFile(join(dir, "r.csv"), "a,b\n1\n1,2,3\n");
    const result = await files.read({ path: "r.csv" });
    assert.ok(result.kind === "csv");
    assert.deepEqual(result.rows, [
      ["1", ""],
      ["1", "2"],
    ]);
  }));

test("images come back as data URLs with their media type; svg is never inlined", () =>
  withProject(async ({ dir, files }) => {
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    await writeFile(join(dir, "p.png"), png);
    const result = await files.read({ path: "p.png" });
    assert.deepEqual(result, {
      kind: "image",
      mediaType: "image/png",
      dataUrl: `data:image/png;base64,${png.toString("base64")}`,
      bytes: 8,
    });
    assert.deepEqual(validateResult("files.read", result), []);
    for (const [name, type] of [
      ["a.jpg", "image/jpeg"],
      ["a.jpeg", "image/jpeg"],
      ["a.gif", "image/gif"],
      ["a.webp", "image/webp"],
    ] as const) {
      await writeFile(join(dir, name), "x");
      const r = await files.read({ path: name });
      assert.ok(r.kind === "image" && r.mediaType === type, name);
    }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    await writeFile(join(dir, "s.svg"), svg);
    const out = await files.read({ path: "s.svg" });
    assert.ok(out.kind === "image");
    assert.equal(out.mediaType, "image/svg+xml");
    assert.equal(out.dataUrl, `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
    assert.ok(!("text" in out));
  }));

test("an image over 5 MiB is reported as binary, not sent", () =>
  withProject(async ({ dir, files }) => {
    await writeFile(join(dir, "huge.png"), Buffer.alloc(5 * 1024 * 1024 + 1));
    assert.deepEqual(await files.read({ path: "huge.png" }), {
      kind: "binary",
      bytes: 5 * 1024 * 1024 + 1,
      mediaType: "image/png",
    });
  }));

test("a pdf is metadata only: its size and sha256 hash", () =>
  withProject(async ({ dir, files }) => {
    await writeFile(join(dir, "paper.pdf"), "%PDF-1.4\n");
    const result = await files.read({ path: "paper.pdf" });
    assert.deepEqual(result, {
      kind: "pdf",
      bytes: 9,
      byteHash: `sha256:${createHash("sha256").update("%PDF-1.4\n").digest("hex")}`,
    });
    assert.deepEqual(validateResult("files.read", result), []);
  }));

test("anything else, including invalid UTF-8 under a text name, is binary", () =>
  withProject(async ({ dir, files }) => {
    await writeFile(join(dir, "data.bin"), Buffer.from([0, 1, 2, 255, 254]));
    assert.deepEqual(await files.read({ path: "data.bin" }), { kind: "binary", bytes: 5 });
    await writeFile(join(dir, "bad.txt"), Buffer.from([0x68, 0xff, 0xfe]));
    assert.deepEqual(await files.read({ path: "bad.txt" }), { kind: "binary", bytes: 3 });
    await writeFile(join(dir, "a.zip"), Buffer.from([0x50, 0x4b, 0, 0]));
    assert.deepEqual(await files.read({ path: "a.zip" }), {
      kind: "binary",
      bytes: 4,
      mediaType: "application/zip",
    });
  }));

test("read refuses paths outside the project, symlinks, directories and bad limits", () =>
  withProject(async ({ dir, outside, files }) => {
    await writeFile(join(outside, "secret.txt"), "s");
    await writeFile(join(dir, "ok.txt"), "o");
    await mkdir(join(dir, "sub"));
    await symlink(join(outside, "secret.txt"), join(dir, "link.txt"));
    await symlink(outside, join(dir, "linkdir"));
    assert.equal(await code(files.read({ path: "../outside/secret.txt" })), "rejected");
    assert.equal(await code(files.read({ path: join(outside, "secret.txt") })), "rejected");
    assert.equal(await code(files.read({ path: "link.txt" })), "rejected");
    assert.equal(await code(files.read({ path: "linkdir/secret.txt" })), "rejected");
    assert.equal(await code(files.read({ path: "sub" })), "rejected");
    assert.equal(await code(files.read({ path: "nope.txt" })), "not_found");
    assert.equal(await code(files.read({ path: "ok.txt", maxBytes: 0 })), "invalid_params");
  }));

test("a thrown message never carries an absolute path", () =>
  withProject(async ({ dir, files }) => {
    try {
      await files.read({ path: "../../etc/passwd" });
      assert.fail("expected a refusal");
    } catch (error) {
      assert.ok(error instanceof MethodError);
      assert.ok(!error.message.includes(dir));
    }
  }));

test("the methods are served through the server with validated params and results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-files-srv-"));
  const server = createWorkbenchServer({ projectDir: dir, watch: false });
  try {
    await writeFile(join(dir, "a.md"), "hi");
    const tree = await server.handle({ id: "1", method: "files.tree", params: {} });
    assert.ok(tree.ok && validateResult("files.tree", tree.result).length === 0);
    const read = await server.handle({ id: "2", method: "files.read", params: { path: "a.md" } });
    assert.ok(read.ok && validateResult("files.read", read.result).length === 0);
    const outside = await server.handle({
      id: "3",
      method: "files.read",
      params: { path: "../x" },
    });
    assert.ok(!outside.ok && outside.error.code === "rejected");
    const bad = await server.handle({ id: "4", method: "files.read", params: { path: "" } });
    assert.ok(!bad.ok && bad.error.code === "invalid_params");
    const info = await server.handle({ id: "5", method: "app.info", params: {} });
    assert.ok(info.ok && !("watch" in (info.result as object)));
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a burst of writes produces one debounced files.changed with project-relative paths", () =>
  withProject(
    async ({ dir, files, changes }) => {
      assert.equal(files.watch, "active");
      await mkdir(join(dir, "notes"));
      await mkdir(join(dir, ".hidden"));
      await new Promise((resolve) => setTimeout(resolve, 50));
      changes.length = 0;
      await writeFile(join(dir, "notes", "one.md"), "1");
      await writeFile(join(dir, "notes", "two.md"), "2");
      await writeFile(join(dir, ".hidden", "skip.md"), "3");
      await new Promise((resolve) => setTimeout(resolve, WATCH_DEBOUNCE_MS + 400));
      assert.equal(changes.length, 1, JSON.stringify(changes));
      const paths = changes[0] ?? [];
      assert.ok(paths.includes("notes/one.md") && paths.includes("notes/two.md"), String(paths));
      assert.ok(!paths.some((p) => p.includes(".hidden")), String(paths));
      assert.deepEqual(validateEvent({ event: "files.changed", data: { paths } }), []);
    },
    { watch: true },
  ));

test("without recursive watch support the service degrades to no events and says so", () =>
  withProject(
    async ({ dir, files, changes }) => {
      assert.equal(files.watch, "unavailable");
      await writeFile(join(dir, "a.md"), "1");
      await new Promise((resolve) => setTimeout(resolve, WATCH_DEBOUNCE_MS + 100));
      assert.deepEqual(changes, []);
      assert.deepEqual((await files.tree({})).entries.length, 1, "the other methods still work");
    },
    {
      watch: true,
      watchFn: () => {
        throw Object.assign(new Error("recursive watch is not supported"), {
          code: "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM",
        });
      },
    },
  ));

test("app.info carries watch only when the watcher is unavailable", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-files-info-"));
  const server = createWorkbenchServer({
    projectDir: dir,
    watchFn: () => {
      throw new Error("no recursive watch");
    },
  });
  try {
    const info = await server.handle({ id: "1", method: "app.info", params: {} });
    assert.ok(info.ok);
    assert.equal((info.result as { watch?: string }).watch, "unavailable");
    assert.deepEqual(validateResult("app.info", info.result), []);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
