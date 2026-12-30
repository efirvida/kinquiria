import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createManuscriptService } from "./manuscript.js";

const FILES = {
  "main.tex": [
    "\\documentclass{report}",
    "\\newcommand{\\named}[2]{\\caption{#1}\\label{fig:#2} \\cite{#1}}",
    "\\begin{document}",
    "\\chapter{Start}\\label{ch:start}",
    "\\input{parts/one}",
    "% \\cref{gone} \\cite{gone}",
    "\\bibliography{refs}",
    "\\end{document}",
  ],
  "parts/one.tex": [
    "\\section{Loads}\\label{twice}",
    "\\named{A}{mine} See \\cref{ch:start,nowhere,fig:mine} and \\ref{lst:code}, as \\cite{known2020,lost2021} say.",
    "\\begin{figure}\\caption{Life}\\label{twice}\\end{figure}",
    "\\begin{lstlisting}[label=lst:code]",
    "\\end{lstlisting}",
    "Again \\cite{lost2021}.",
  ],
  "refs.bib": ["@book{known2020,", "  title = {Known}", "}"],
};

test("a manuscript at a glance: its parts with their places, and what does not add up", async () => {
  const projectDir = await mkdtemp(join(tmpdir(), "wb-overview-"));
  try {
    await mkdir(join(projectDir, "parts"));
    for (const [path, lines] of Object.entries(FILES))
      await writeFile(join(projectDir, path), lines.join("\n"));
    const port = createManuscriptService({
      projectDir,
      now: () => new Date(0),
      changed: () => undefined,
      citable: () => ({ keys: new Map(), where: new Map() }) as never,
    } as never).portFor(() => []);
    // Asked of a part, it is that of the whole.
    const found = await port.overview("parts/one.tex");
    assert.equal(found.main, "main.tex");
    assert.deepEqual(
      found.sections.map((one) => one.trim()),
      ["1 Start (main.tex:4)", "1.1 Loads (parts/one.tex:1)"],
    );
    assert.deepEqual(found.floats, ["figure 1.1: Life (parts/one.tex:3)"]);
    assert.equal(found.citations, 2);
    const { citationsWithoutEntry, referencesWithoutLabel, labelsWrittenTwice } = found.problems;
    assert.deepEqual(citationsWithoutEntry, [
      { name: "lost2021", at: ["parts/one.tex:2", "parts/one.tex:6"] },
    ]);
    assert.deepEqual(referencesWithoutLabel, [{ name: "nowhere", at: ["parts/one.tex:2"] }]);
    assert.deepEqual(labelsWrittenTwice, [
      { name: "twice", at: ["parts/one.tex:1", "parts/one.tex:3"] },
    ]);
    // With the labels of another document, and with no LaTeX to ask, it says what it does not know.
    assert.equal(
      found.notChecked.some((one) => one.startsWith("referencesWithoutLabel")),
      false,
    );
    const main = await readFile(join(projectDir, "main.tex"), "utf8");
    await writeFile(join(projectDir, "main.tex"), `\\externaldocument{other}\n${main}`);
    const beside = await port.overview("main.tex");
    assert.deepEqual(beside.problems.referencesWithoutLabel, []);
    assert.ok(beside.notChecked.some((one) => one.startsWith("referencesWithoutLabel")));
    // The entries of its bibliography are read as the text is.
    assert.match((await port.read("refs.bib")).text, /@book\{known2020/);
    await assert.rejects(port.read("notes.md"), /not a \.tex file/);
  } finally {
    await rm(projectDir, { recursive: true, force: true });
  }
});
