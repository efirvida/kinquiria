import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createLooking } from "./looking.js";

test("the agent hears of the open file, its revision and the lines selected, never of its text", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-looking-"));
  try {
    await writeFile(join(dir, "paper.tex"), "A secret sentence.\nAnother.\n");
    const looking = createLooking(dir, (id) => (id === "F-1" ? "campus" : undefined));
    assert.equal(looking.state(), undefined);
    const from = { line: 1, column: 3 };
    looking.set({ view: "files", file: { path: "paper.tex", from, to: { line: 2, column: 4 } } });
    const state = looking.state();
    assert.match(state?.openFile?.revision ?? "", /^sha256:[0-9a-f]{64}$/);
    assert.equal(state?.openFile?.selection, "line 1 column 3 to line 2 column 4");
    assert.doesNotMatch(JSON.stringify(state), /secret/);
    looking.set({ view: "files", file: { path: "paper.tex", from } });
    assert.equal(looking.state()?.openFile?.selection, "caret at line 1");
    looking.set({ view: "files", file: { path: "paper.tex", cells: "cell=3,2-7,4" } });
    assert.match(looking.state()?.openFile?.selection ?? "", /^cells cell=3,2-7,4 /);
    // In a folder of another computer: it is not the file of the project that is called the same.
    looking.set({ view: "notebook", file: { path: "paper.tex", folder: "F-1", from } });
    assert.deepEqual(looking.state()?.openFile, {
      path: "paper.tex",
      there: { folder: "F-1", computer: "campus" },
      selection: "caret at line 1",
    });
    looking.set({ view: "notebook", file: { path: "paper.tex", folder: "F-2" } });
    assert.equal(looking.state()?.openFile, undefined);
    looking.set({ view: "library", ids: ["lib/one"] });
    assert.deepEqual(looking.state()?.selectedIds, ["lib/one"]);
    for (const path of ["gone.tex", "../outside.tex"]) {
      looking.set({ view: "files", file: { path } });
      assert.equal(looking.state()?.openFile, undefined, path);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
