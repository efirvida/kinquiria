import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { allLacked, packagesOf } from "./tex-lacks.js";

test("the packages of a source are the ones it loads, not those of a comment or of a command's argument", () => {
  assert.deepEqual(
    packagesOf(
      "\\documentclass[12pt,\n oneside]{thesis} % \\usepackage{no}\n\\usepackage{a, b-c}\n%\\usepackage{old}\n\\RequirePackage[x]{d}\n\\newcommand{\\use}[1]{\\usepackage{#1}}\n10\\% \\usepackage{e}",
    ),
    ["thesis.cls", "a.sty", "b-c.sty", "d.sty", "e.sty"],
  );
});

test("one look finds all that is lacked: of the document, of its own class, and of what is installed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-lacks-"));
  try {
    const main = join(dir, "main.tex");
    const chapter = join(dir, "one.tex");
    await writeFile(main, "\\documentclass{own}\\usepackage{babel}\\input{one}");
    await writeFile(join(dir, "own.cls"), "\\LoadClass{memoir}\\RequirePackage{graph}");
    await writeFile(chapter, "\\usepackage{late}");
    await writeFile(join(dir, "graph.sty"), "\\RequirePackage{deep}");
    const calls: string[][] = [];
    const looked = await allLacked({
      main,
      files: [main, chapter],
      first: ["memoir.cls"],
      env: {},
      find: () => "/usr/bin/kpsewhich",
      run: async ({ args }) => {
        calls.push([...args]);
        return {
          exit: 1,
          timedOut: false,
          cancelled: false,
          logTruncated: false,
          log: args.includes("babel.sty") ? `${join(dir, "babel.sty")}\n` : "",
        };
      },
    });
    assert.deepEqual(looked, ["memoir.cls", "late.sty", "deep.sty"]);
    assert.deepEqual(calls[0], ["babel.sty", "late.sty"]);
    // With nothing to look with, what stopped the build is still said.
    assert.deepEqual(
      await allLacked({
        main,
        files: [],
        first: ["memoir.cls"],
        env: {},
        find: () => undefined,
        run: async () => assert.fail("nothing to run"),
      }),
      ["memoir.cls"],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
