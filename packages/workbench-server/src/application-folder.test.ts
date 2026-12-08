import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { APPLICATION_FOLDER_CODE, APPLICATION_FOLDER_MESSAGE } from "./application-folder.js";
import { createDocumentService, revisionOf } from "./documents.js";
import { MethodError } from "./errors.js";
import { createFilesService } from "./files.js";
import { createNotesService } from "./notes.js";

const FOLDER = layoutRelative("applicationFolder");
const DESCRIPTOR = layoutRelative("projectFile");

async function withProject(
  run: (ctx: {
    dir: string;
    files: ReturnType<typeof createFilesService>;
    docs: ReturnType<typeof createDocumentService>;
    changes: string[][];
  }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "wb-appfolder-"));
  const dir = join(root, "project");
  await mkdir(dir);
  await mkdir(layoutPath(dir, "notes"), { recursive: true });
  await writeFile(join(dir, DESCRIPTOR), "name: p\n");
  await writeFile(layoutPath(dir, "notes", "idea.md"), "# Idea\n");
  await writeFile(join(dir, "visible.txt"), "visible");
  const changes: string[][] = [];
  const changed = (paths: readonly string[]) => changes.push([...paths]);
  const files = createFilesService({ projectDir: dir, changed, watch: false });
  const docs = createDocumentService({ projectDir: dir, changed });
  try {
    await run({ dir, files, docs, changes });
  } finally {
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
}

/** The one typed refusal. */
async function refused(operation: () => Promise<unknown>, what: string) {
  try {
    await operation();
  } catch (error) {
    assert.ok(error instanceof MethodError, `${what}: a typed refusal, got ${String(error)}`);
    assert.equal(error.code, APPLICATION_FOLDER_CODE, what);
    assert.equal(error.message, APPLICATION_FOLDER_MESSAGE, what);
    return;
  }
  assert.fail(`${what}: expected a refusal`);
}

/** Every way of writing a path into the folder; none of them may reach it. */
const SPELLINGS = [
  DESCRIPTOR,
  `./${DESCRIPTOR}`,
  `a/../${DESCRIPTOR}`,
  `${FOLDER.toUpperCase()}/project.yaml`,
  `${FOLDER[0]}${FOLDER.slice(1).toUpperCase()}/project.yaml`,
  `${FOLDER}//project.yaml`,
  FOLDER,
  `${FOLDER}/`,
  `${FOLDER}/sessions/new.json`,
];

test("the Files tree never lists the application's folder, with or without includeHidden", () =>
  withProject(async ({ dir, files }) => {
    await mkdir(join(dir, ".git"));
    await writeFile(join(dir, ".profile"), "k=v");
    const plain = (await files.tree({})).entries.map((entry) => entry.name);
    const hidden = (await files.tree({ includeHidden: true })).entries.map((entry) => entry.name);
    assert.ok(!plain.includes(FOLDER) && !hidden.includes(FOLDER));
    assert.deepEqual(hidden, [".git", ".profile", "visible.txt"]);
  }));

test("files.tree and files.read refuse the folder and everything in it, by any spelling", () =>
  withProject(async ({ files }) => {
    for (const path of SPELLINGS) {
      await refused(() => files.tree({ dir: path, includeHidden: true }), `tree ${path}`);
      await refused(() => files.read({ path }), `read ${path}`);
    }
  }));

test("files.read2, write, create, mkdir, rename and delete refuse the folder, and change nothing", () =>
  withProject(async ({ dir, docs, changes }) => {
    const before = await readFile(join(dir, DESCRIPTOR), "utf8");
    const revision = revisionOf(Buffer.from(before));
    for (const path of SPELLINGS) {
      await refused(() => docs.read({ path }), `read2 ${path}`);
      await refused(() => docs.write({ path, text: "x", baseRevision: revision }), `write ${path}`);
      await refused(() => docs.create({ path: `${path}/new.txt`, text: "x" }), `create ${path}`);
      await refused(() => docs.mkdir({ path: `${path}/sub` }), `mkdir ${path}`);
      await refused(() => docs.rename({ from: path, to: "moved.txt" }), `rename source ${path}`);
      await refused(
        () => docs.rename({ from: "visible.txt", to: path }),
        `rename destination ${path}`,
      );
      await refused(() => docs.delete({ path, revision }), `delete ${path}`);
    }
    assert.equal(await readFile(join(dir, DESCRIPTOR), "utf8"), before);
    assert.equal(await readFile(join(dir, "visible.txt"), "utf8"), "visible");
    assert.deepEqual(changes, []);
  }));

test("a symlink that points into the folder, or a path through one, is refused and changes nothing", () =>
  withProject(async ({ dir, files, docs }) => {
    await symlink(join(dir, FOLDER), join(dir, "shortcut"));
    await symlink(join(dir, DESCRIPTOR), join(dir, "descriptor-link"));
    for (const path of ["shortcut", "shortcut/project.yaml", "descriptor-link"]) {
      await assert.rejects(() => files.read({ path }), MethodError, `read ${path}`);
      await assert.rejects(() => docs.read({ path }), MethodError, `read2 ${path}`);
      await assert.rejects(
        () => docs.write({ path, text: "x", baseRevision: "sha256:0" }),
        MethodError,
        `write ${path}`,
      );
      await assert.rejects(
        () => docs.delete({ path, revision: "sha256:0" }),
        MethodError,
        `delete ${path}`,
      );
      await assert.rejects(
        () => docs.rename({ from: "visible.txt", to: path }),
        MethodError,
        `rename to ${path}`,
      );
    }
    assert.equal(await readFile(join(dir, DESCRIPTOR), "utf8"), "name: p\n");
  }));

test("a path that leaves the project and comes back is refused, not read", () =>
  withProject(async ({ files, docs }) => {
    for (const path of [`../project/${DESCRIPTOR}`, `../project/${FOLDER}`]) {
      await assert.rejects(() => files.read({ path }), MethodError);
      await assert.rejects(() => docs.read({ path }), MethodError);
    }
  }));

test("the person's own files, and what only resembles the folder's name, are not affected", () =>
  withProject(async ({ dir, files, docs }) => {
    const created = await docs.create({
      path: `${FOLDER}-copy/notes.txt`,
      text: "mine",
    });
    assert.equal(created.revision, revisionOf(Buffer.from("mine")));
    assert.equal((await files.read({ path: `${FOLDER}-copy/notes.txt` })).kind, "text");
    await docs.create({ path: `sub/${FOLDER}/x.txt`, text: "nested" });
    assert.equal(await readFile(join(dir, "sub", FOLDER, "x.txt"), "utf8"), "nested");
    const read = await docs.read({ path: "visible.txt" });
    await docs.write({
      path: "visible.txt",
      text: "changed",
      baseRevision: read.revision,
    });
    await docs.rename({ from: "visible.txt", to: "renamed.txt" });
  }));

test("the application's own writers do not go through the file methods and keep working", () =>
  withProject(async ({ dir, docs }) => {
    // `writeNew` takes a path the application already resolved: what notes, settings and the ledger use.
    const target = layoutPath(dir, "notes", "made-by-the-application.md");
    await docs.writeNew(target, Buffer.from("# made\n"));
    assert.equal(await readFile(target, "utf8"), "# made\n");
  }));

test("notes.read reads a note the list gave, and nothing else in the hidden folder", () =>
  withProject(async ({ dir, docs }) => {
    const notes = createNotesService({
      projectDir: dir,
      now: () => new Date(),
      documents: docs,
      mapFiles: async () => new Map(),
    });
    const listed = (await notes.list()).notes;
    assert.deepEqual(
      listed.map((note) => note.path),
      [layoutRelative("notes", "idea.md")],
    );
    assert.equal((await notes.read(listed[0]?.path ?? "")).text, "# Idea\n");
    await writeFile(join(dir, FOLDER, "other.json"), "{}");
    await symlink(join(dir, DESCRIPTOR), layoutPath(dir, "notes", "link.md"));
    for (const path of [
      DESCRIPTOR,
      `${FOLDER}/other.json`,
      "visible.txt",
      layoutRelative("notes", "link.md"),
      layoutRelative("notes", "sub", "x.md"),
      `${layoutRelative("notes")}/../project.yaml`,
      "../outside/x.md",
    ])
      await assert.rejects(() => notes.read(path), Error, path);
    await assert.rejects(() => notes.read(layoutRelative("notes", "absent.md")), {
      code: "not_found",
    });
  }));
