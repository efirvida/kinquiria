import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { addFiles } from "../src/main/add-files.ts";

it("copies the files a person gives to the project under free names, and says what it could not copy", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-add-"));
  try {
    const from = join(dir, "from");
    const project = join(dir, "project");
    await mkdir(join(from, "folder"), { recursive: true });
    await mkdir(project);
    await writeFile(join(from, "data.csv"), "new\n");
    await writeFile(join(from, "refs.bib"), "@book{a}\n");
    await writeFile(join(project, "data.csv"), "mine\n");
    const answer = await addFiles(project, [
      join(from, "data.csv"),
      join(from, "refs.bib"),
      join(from, "folder"),
      join(from, "gone.pdf"),
      "relative.txt",
      7,
    ]);
    assert.deepEqual(answer, {
      added: ["data-2.csv", "refs.bib", "folder"],
      refused: ["gone.pdf", "relative.txt", ""],
    });
    assert.deepEqual((await readdir(project)).sort(), [
      "data-2.csv",
      "data.csv",
      "folder",
      "refs.bib",
    ]);
    assert.equal(await readFile(join(project, "data.csv"), "utf8"), "mine\n");
    assert.equal(await readFile(join(project, "data-2.csv"), "utf8"), "new\n");
    assert.equal(await readFile(join(from, "data.csv"), "utf8"), "new\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("copies files and whole folders into a folder of the project, and never outside it nor where the application keeps its own", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-add-"));
  try {
    const run = join(dir, "from", "run.1");
    const project = join(dir, "from", "project");
    await mkdir(join(run, "deep"), { recursive: true });
    await mkdir(join(run, ".git"));
    await mkdir(join(project, "data", "run.1"), { recursive: true });
    await mkdir(join(project, ".kinquiria"));
    await writeFile(join(run, "deep", "a.csv"), "1\n");
    await writeFile(join(run, ".git", "config"), "x");
    await symlink(dir, join(run, "out"));
    await symlink(dir, join(project, "away"));

    assert.deepEqual(await addFiles(project, [run, join(run, "deep", "a.csv")], "data"), {
      added: ["data/run.1-2", "data/a.csv"],
      refused: [],
    });
    assert.deepEqual((await readdir(join(project, "data", "run.1-2"))).sort(), ["deep"]);
    assert.equal(await readFile(join(project, "data/run.1-2/deep/a.csv"), "utf8"), "1\n");

    for (const to of ["away", "..", "data/../..", ".kinquiria", "nowhere", "data/a.csv"])
      assert.deepEqual(
        await addFiles(project, [join(run, "deep", "a.csv")], to),
        { added: [], refused: ["a.csv"] },
        to,
      );
    // What has no file of its own, and what is of Git.
    assert.deepEqual(await addFiles(project, ["", join(run, ".git")], "data"), {
      added: [],
      refused: ["", ".git"],
    });
    // The folder that has the project inside.
    assert.deepEqual(await addFiles(project, [join(dir, "from")], "data"), {
      added: [],
      refused: ["from"],
    });
    assert.deepEqual((await readdir(join(project, "data"))).sort(), ["a.csv", "run.1", "run.1-2"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
