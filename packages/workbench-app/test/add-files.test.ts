import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
// @ts-expect-error TS5097: Node runs this source test directly and needs the file's own extension.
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
      added: ["data-2.csv", "refs.bib"],
      refused: ["folder", "gone.pdf"],
    });
    assert.deepEqual((await readdir(project)).sort(), ["data-2.csv", "data.csv", "refs.bib"]);
    assert.equal(await readFile(join(project, "data.csv"), "utf8"), "mine\n");
    assert.equal(await readFile(join(project, "data-2.csv"), "utf8"), "new\n");
    assert.equal(await readFile(join(from, "data.csv"), "utf8"), "new\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
