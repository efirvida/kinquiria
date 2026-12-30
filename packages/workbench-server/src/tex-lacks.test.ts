import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { allLacked, createTexShelf, packagesOf } from "./tex-lacks.js";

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
    const shelf = createTexShelf({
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
    const looked = await allLacked(shelf, main, [main, chapter], ["memoir.cls"]);
    assert.deepEqual(looked, ["memoir.cls", "late.sty", "deep.sty"]);
    assert.deepEqual(calls[0], ["babel.sty", "late.sty"]);
    // With nothing to look with, what stopped the build is still said.
    assert.deepEqual(
      await allLacked(
        createTexShelf({
          env: {},
          find: () => undefined,
          run: async () => assert.fail("nothing to run"),
        }),
        main,
        [],
        ["memoir.cls"],
      ),
      ["memoir.cls"],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/** A manuscript, the packages its LaTeX has, and what is said of it before a build. */
async function lookedAt(files: Record<string, string>, has: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "wb-lacks-"));
  try {
    const tex = join(dir, "tex");
    await mkdir(tex);
    for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
    for (const [name, text] of Object.entries(has)) await writeFile(join(tex, name), text);
    const shelf = createTexShelf({
      env: {},
      find: () => "kpsewhich",
      run: async ({ args }) => ({
        exit: 1,
        timedOut: false,
        cancelled: false,
        logTruncated: false,
        log: args.flatMap((name) => (name in has ? [join(tex, name)] : [])).join("\n"),
      }),
    });
    const looked = await shelf(join(dir, "main.tex"), []);
    return {
      lacked: looked?.lacked.map(({ file, at }) => [file, at && basename(at.path), at?.line]),
      notLoaded: looked?.notLoaded.map((one) => [one.name, one.package, one.line]),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("what is lacked is said with its line, and not what is loaded only in some case", async () => {
  assert.deepEqual(
    await lookedAt(
      {
        "main.tex":
          "\\documentclass{article}\n\\newif\\ifdraft\n\\usepackage{own, siunitx}\n\\ifdraft\\usepackage{never}\\fi\n\\IfFileExists{maybe.sty}{\\usepackage{maybe}}{}\n\\toprule",
        "own.sty": "\n\\RequirePackage{deep}",
      },
      { "article.cls": "\\ifnum1=1 \\RequirePackage{odd}\\fi \\RequirePackage{inner}" },
    ),
    {
      lacked: [
        ["siunitx.sty", "main.tex", 3],
        ["deep.sty", "own.sty", 2],
        ["inner.sty", undefined, undefined],
      ],
      // A package that is missing may bring it.
      notLoaded: [],
    },
  );
});

test("a pasted command is said with its package, unless something has it", async () => {
  const of = async (preamble: string, has: Record<string, string> = {}) =>
    (
      await lookedAt(
        {
          "main.tex": `\\documentclass{article}\n${preamble}\n\\toprule \\begin{tabularx}\n% \\cref{a}\n\\begin{verbatim}\\cref{a}\\end{verbatim}`,
        },
        { "article.cls": "", ...has },
      )
    ).notLoaded;
  assert.deepEqual(await of(""), [
    ["\\toprule", "booktabs", 3],
    ["tabularx", "tabularx", 3],
  ]);
  assert.deepEqual(
    await of("\\usepackage{booktabs,own}", { "booktabs.sty": "", "own.sty": "\\def\\tabularx{}" }),
    [],
  );
  assert.deepEqual(await of("\\newcommand{\\toprule}{}\\newenvironment{tabularx}{}{}"), []);
});
