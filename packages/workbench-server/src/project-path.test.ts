import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, sep } from "node:path";
import { test } from "node:test";
import { layoutRelative } from "@kinquiria/core";
import { APPLICATION_FOLDER_CODE } from "./application-folder.js";
import { InvalidParams, MethodError } from "./errors.js";
import { sha256OfFile } from "./file-io.js";
import { confineToProject, type Reach } from "./project-path.js";

const FOLDER = layoutRelative("applicationFolder");
const REACHES: readonly Reach[] = ["files", "visible", "application"];

async function withProject(run: (ctx: { dir: string; outside: string }) => Promise<void>) {
  const top = await realpath(await mkdtemp(join(tmpdir(), "wb-project-path-")));
  const dir = join(top, "project");
  const outside = join(top, "outside");
  await mkdir(join(dir, "analysis"), { recursive: true });
  await mkdir(join(dir, FOLDER, "notes"), { recursive: true });
  await mkdir(join(dir, ".hidden"));
  await mkdir(outside);
  await writeFile(join(dir, "analysis", "a.txt"), "a");
  await writeFile(join(dir, FOLDER, "notes", "idea.md"), "# Idea\n");
  await writeFile(join(dir, ".hidden", "h.txt"), "h");
  await writeFile(join(outside, "secret.txt"), "secret");
  try {
    await run({ dir, outside });
  } finally {
    await rm(top, { recursive: true, force: true });
  }
}

/** The refusal a path gets: its code, and its message checked for what it must never say. */
function refused(dir: string, path: string, reach: Reach): string {
  try {
    confineToProject(dir, path, reach);
  } catch (error) {
    if (error instanceof InvalidParams) return "invalid_params";
    assert.ok(error instanceof MethodError, `${reach} ${JSON.stringify(path)}: ${String(error)}`);
    assert.ok(!/secret|outside/.test(error.message), `echoes the path: ${error.message}`);
    return error.code;
  }
  return "admitted";
}

test("a path inside the project is given whole: the real root, the place on disk and its name with /", () =>
  withProject(async ({ dir }) => {
    for (const reach of REACHES)
      assert.deepEqual(confineToProject(dir, "analysis/a.txt", reach), {
        root: dir,
        target: join(dir, "analysis", "a.txt"),
        rel: "analysis/a.txt",
      });
    // A file that does not exist yet has a place too: a write needs it.
    assert.equal(confineToProject(dir, "analysis/new/b.txt", "files").rel, "analysis/new/b.txt");
    // Climbing that stays inside is only another spelling.
    assert.equal(
      confineToProject(dir, "analysis/../analysis/a.txt", "files").rel,
      "analysis/a.txt",
    );
    assert.equal(
      confineToProject(dir, join(dir, "analysis", "a.txt"), "files").rel,
      "analysis/a.txt",
    );
    // The project folder itself, for the callers that list it.
    assert.deepEqual(confineToProject(dir, ".", "files"), { root: dir, target: dir, rel: "" });
  }));

test("the project reached through a symbolic link is named by its real folder", () =>
  withProject(async ({ dir }) => {
    const alias = join(dir, "..", "alias");
    await symlink(dir, alias);
    assert.deepEqual(confineToProject(alias, "analysis/a.txt", "files"), {
      root: dir,
      target: join(dir, "analysis", "a.txt"),
      rel: "analysis/a.txt",
    });
  }));

test("an empty path and a NUL byte are not paths, for any reach", () =>
  withProject(async ({ dir }) => {
    for (const reach of REACHES)
      for (const path of ["", "a\0b.txt", "analysis/a.txt\0", "\0"])
        assert.throws(() => confineToProject(dir, path, reach), InvalidParams, `${reach} ${path}`);
  }));

test("climbing out, an absolute path and a path that leaves and names a sibling are refused, for any reach", () =>
  withProject(async ({ dir, outside }) => {
    const paths = [
      "..",
      "../outside/secret.txt",
      "analysis/../../outside/secret.txt",
      "../../../../../../../../etc/passwd",
      join(outside, "secret.txt"),
      "/etc/passwd",
      // A sibling whose name begins as the project's does is not inside it.
      "../project-copy/x.txt",
    ];
    for (const reach of REACHES)
      for (const path of paths) assert.equal(refused(dir, path, reach), "rejected", path);
  }));

test("a library root outside the project, which the harness admits for the agent, is refused here", () =>
  withProject(async ({ dir, outside }) => {
    const previous = process.env.KINQUIRIA_LIBRARY_ROOTS;
    process.env.KINQUIRIA_LIBRARY_ROOTS = [outside, join(outside, "other")].join(delimiter);
    try {
      for (const reach of REACHES) {
        assert.equal(refused(dir, join(outside, "secret.txt"), reach), "rejected");
        assert.equal(refused(dir, "../outside/secret.txt", reach), "rejected");
      }
    } finally {
      if (previous === undefined) delete process.env.KINQUIRIA_LIBRARY_ROOTS;
      else process.env.KINQUIRIA_LIBRARY_ROOTS = previous;
    }
  }));

test("a symbolic link is never followed: out of the project, inside it, to a file, to a folder, or dangling", () =>
  withProject(async ({ dir, outside }) => {
    await symlink(outside, join(dir, "out-dir"));
    await symlink(join(outside, "secret.txt"), join(dir, "out-file.txt"));
    await symlink(join(dir, "analysis"), join(dir, "in-dir"));
    await symlink(join(dir, "analysis", "a.txt"), join(dir, "in-file.txt"));
    await symlink(join(dir, "nowhere"), join(dir, "dangling.txt"));
    await symlink(outside, join(dir, "analysis", "deep"));
    await symlink(join(dir, FOLDER), join(dir, "into-application"));
    const paths = [
      "out-dir",
      "out-dir/secret.txt",
      "out-dir/new.txt",
      "out-file.txt",
      "in-dir/a.txt",
      "in-file.txt",
      "dangling.txt",
      "analysis/deep/secret.txt",
      "into-application/notes/idea.md",
    ];
    for (const reach of REACHES)
      for (const path of paths) assert.equal(refused(dir, path, reach), "rejected", path);
  }));

test("the application's folder is refused as a file by any spelling, and open only to the services that live in it", () =>
  withProject(async ({ dir }) => {
    const spellings = [
      FOLDER,
      `${FOLDER}/notes/idea.md`,
      `./${FOLDER}/notes/idea.md`,
      `analysis/../${FOLDER}/notes/idea.md`,
      `../project/${FOLDER}/notes/idea.md`,
      `${FOLDER}//notes/idea.md`,
      FOLDER.toUpperCase(),
      join(dir, FOLDER, "notes", "idea.md"),
      // Through a file of the folder: refused before the file system is looked at.
      `${FOLDER}/notes/idea.md/under`,
      `${FOLDER}/not-yet/there.txt`,
    ];
    for (const path of spellings) {
      assert.equal(refused(dir, path, "files"), APPLICATION_FOLDER_CODE, path);
      assert.equal(refused(dir, path, "visible"), "rejected", path);
    }
    assert.equal(
      confineToProject(dir, `${FOLDER}/notes/idea.md`, "application").rel,
      `${FOLDER}/notes/idea.md`,
    );
    // What only resembles the folder's name is the person's.
    assert.equal(refused(dir, `${FOLDER}-copy/x.txt`, "files"), "admitted");
    assert.equal(refused(dir, `analysis/${FOLDER}`, "files"), "admitted");
  }));

test("the reach `visible` admits no hidden or skipped folder anywhere on the path; `files` admits the person's", () =>
  withProject(async ({ dir }) => {
    for (const path of [
      ".hidden/h.txt",
      "analysis/../.hidden/h.txt",
      "analysis/.cache/x",
      "node_modules/pkg/n.ipynb",
      "analysis/__pycache__/x.pyc",
      ".git/config",
    ]) {
      assert.equal(refused(dir, path, "visible"), "rejected", path);
      assert.equal(refused(dir, path, "files"), "admitted", path);
    }
  }));

test("a path through a file is not found, not a system error", () =>
  withProject(async ({ dir }) => {
    for (const reach of REACHES)
      assert.equal(refused(dir, "analysis/a.txt/under.txt", reach), "not_found");
  }));

test("a backslash is a separator only where the system says so, and never a way out", () =>
  withProject(async ({ dir }) => {
    for (const path of ["..\\outside\\secret.txt", "analysis\\..\\..\\outside\\secret.txt"]) {
      if (sep === "\\") {
        assert.equal(refused(dir, path, "files"), "rejected", path);
        continue;
      }
      // On POSIX the whole text is one file name of the project folder.
      const place = confineToProject(dir, path, "files");
      assert.equal(place.target, join(dir, path));
      assert.equal(place.rel, path);
    }
    // The application's folder is told with either separator, on any system.
    assert.equal(refused(dir, `${FOLDER}\\notes\\idea.md`, "files"), APPLICATION_FOLDER_CODE);
    assert.equal(refused(dir, ".hidden\\h.txt", "visible"), "rejected");
    // A drive letter is a relative name on POSIX and another root on Windows.
    assert.notEqual(refused(dir, "C:\\Windows\\win.ini", "files"), undefined);
    if (sep === "\\") assert.equal(refused(dir, "C:\\Windows\\win.ini", "files"), "rejected");
  }));

test("the hash of a file read as a stream is sha256: and the hex of its bytes", () =>
  withProject(async ({ dir }) => {
    assert.equal(
      await sha256OfFile(join(dir, "analysis", "a.txt")),
      "sha256:ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
    );
  }));
