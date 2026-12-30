import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { flatten, writeFolder } from "./flat-manuscript.js";

const flat = (files: Readonly<Record<string, string>>, comments = false) => {
  const projectDir = mkdtempSync(join(tmpdir(), "wb-flat-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(projectDir, dirname(path)), { recursive: true });
    writeFileSync(join(projectDir, path), text);
  }
  return flatten({ projectDir, main: "paper/main.tex", plain: new Map(), comments });
};
const doc = (body: string, head = "") =>
  `\\documentclass{article}\n${head}\\begin{document}\n${body}\n\\end{document}\n`;

test("a part is written where it is brought in, and its own parts in it", async () => {
  const made = await flat({
    "paper/main.tex": doc("\\input{parts/one}\nAfter.\n\\include{two}"),
    "paper/parts/one.tex": "One.\n\\input{parts/deep.tex} same line\n",
    "paper/parts/deep.tex": "Deep.\n",
    "paper/two.tex": "Two.\n\\endinput\nNot read.\n",
  });
  assert.equal(made.tex, doc("One.\nDeep.\n same line\nAfter.\n\\clearpage\nTwo.\n\\clearpage"));
  assert.deepEqual(made.missing, []);
});

test("what the package import brings in has its own files beside it", async () => {
  const made = await flat({
    "paper/main.tex": doc("\\import{parts/one/}{index}\n\\includegraphics{plot.pdf}"),
    "paper/parts/one/index.tex":
      "One.\n\\input{more}\n\\subimport{deep/}{end}\n\\includegraphics{plot.pdf}\n",
    "paper/parts/one/more.tex": "More.\n",
    "paper/parts/one/deep/end.tex": "\\input{last}\n",
    "paper/parts/one/deep/last.tex": "Last.\n",
    "paper/parts/one/plot.pdf": "of the part",
    "paper/plot.pdf": "of the paper",
  });
  assert.deepEqual(made.missing, []);
  assert.doesNotMatch(made.tex, /import/);
  assert.match(
    made.tex,
    /One\.\s+More\.\s+Last\.\s+\\includegraphics\{(plot(?:-2)?\.pdf)\}\s+\\includegraphics\{(?!\1)plot(?:-2)?\.pdf\}/,
  );
});

test("a subfile gives its body, and one left out by includeonly gives its page break", async () => {
  const made = await flat({
    "paper/main.tex": doc("\\subfile{s}\n\\include{a}\n\\include{b}", "\\includeonly{b}\n"),
    "paper/s.tex": "\\documentclass[main]{subfiles}\n\\begin{document}Inside.\\end{document}\n",
    "paper/a.tex": "Hidden.\n",
    "paper/b.tex": "Shown.\n",
  });
  assert.match(made.tex, /Inside\./);
  assert.equal(made.tex.match(/\\documentclass/g)?.length, 1);
  assert.doesNotMatch(made.tex, /Hidden/);
  assert.match(made.tex, /Shown/);
});

test("figures with the same name go apart, under names without spaces, found through graphicspath", async () => {
  const made = await flat({
    "paper/main.tex": doc(
      "\\includegraphics[width=1cm]{a/plot}\n\\includegraphics{b/plot.png}\n\\includegraphics{my plot v1.2.pdf}\n\\verb|\\includegraphics{x}|",
      "\\graphicspath{{img/}}\n",
    ),
    "paper/a/plot.png": "a",
    "paper/b/plot.png": "b",
    "paper/img/my plot v1.2.pdf": "c",
  });
  assert.deepEqual(
    made.files.map(({ name, bytes }) => [name, bytes.toString()]),
    [
      ["plot.png", "a"],
      ["plot-2.png", "b"],
      ["my-plot-v1-2.pdf", "c"],
    ],
  );
  assert.match(
    made.tex,
    /\[width=1cm\]\{plot\.png\}\n\\includegraphics\{plot-2\.png\}\n\\includegraphics\{my-plot-v1-2\.pdf\}/,
  );
  assert.match(made.tex, /\\verb\|\\includegraphics\{x\}\|/);
});

test("the bibliographies and the styles beside it go, with those a style asks for; what is not there is said", async () => {
  const made = await flat({
    "paper/main.tex":
      "\\documentclass{journal}\n\\usepackage{amsmath,sty/mine}\n\\begin{document}\n\\includegraphics{gone}\n\\bibliographystyle{own}\n\\bibliography{refs,lib/more}\n\\end{document}\n",
    "paper/journal.cls": "\\RequirePackage{inner}\n",
    "paper/inner.sty": "",
    "paper/sty/mine.sty": "",
    "paper/own.bst": "",
    "paper/refs.bib": "@book{a}",
    "paper/lib/more.bib": "@book{b}",
  });
  assert.deepEqual(made.files.map(({ name }) => name).sort(), [
    "inner.sty",
    "journal.cls",
    "mine.sty",
    "more.bib",
    "own.bst",
    "refs.bib",
  ]);
  assert.match(made.tex, /\\usepackage\{amsmath,mine\}/);
  assert.match(made.tex, /\\bibliography\{refs,more\}/);
  assert.deepEqual(made.missing, ["gone"]);
});

test("comments and what is after the end stay only when asked for", async () => {
  const files = { "paper/main.tex": `${doc("Text. % for us")}Old notes.\n` };
  assert.equal((await flat(files)).tex, doc("Text. %"));
  assert.equal((await flat(files, true)).tex, files["paper/main.tex"]);
});

test("a file that brings itself in is refused, and nothing outside the project is read", async () => {
  await assert.rejects(
    flat({ "paper/main.tex": doc("\\input{a}"), "paper/a.tex": "\\input{a}" }),
    /brings itself in/,
  );
  const made = await flat({ "paper/main.tex": doc("\\input{../../../etc/hostname.tex}") });
  assert.deepEqual(made.missing, ["../../../etc/hostname.tex"]);
});

test("the folder gets a free name, and nothing is left of one that failed", async () => {
  const parent = mkdtempSync(join(tmpdir(), "wb-flat-"));
  const files = [{ name: "a.tex", bytes: "x" }];
  assert.equal(await writeFolder(parent, "p", files), "p");
  assert.equal(await writeFolder(parent, "p", files), "p-2");
  await assert.rejects(writeFolder(parent, "q", [...files, ...files]));
  assert.deepEqual(readdirSync(parent).sort(), ["p", "p-2"]);
  assert.equal(readFileSync(join(parent, "p-2", "a.tex"), "utf8"), "x");
});
