import assert from "node:assert/strict";
import { test } from "node:test";
import { abstractOf, countWords, joinDocument, proseOf, sectionsOf } from "./index.js";

test("the files are one text, and every place is of the file it was written in", () => {
  const document = joinDocument(
    "paper/main.tex",
    new Map([
      [
        "paper/main.tex",
        "\\begin{document}\n\\section{One}\n% \\input{sections/no}\n\\input{sections/two}\nafter\n\\end{document}\n",
      ],
      ["paper/sections/two.tex", "\\section{Two}\nwords here\n"],
    ]),
  );
  assert.deepEqual(document.placeOf(document.text.indexOf("words")), {
    path: "paper/sections/two.tex",
    offset: 14,
    line: 2,
  });
  assert.deepEqual(document.placeOf(document.text.indexOf("after")).line, 5);
  assert.deepEqual(
    sectionsOf(document.visible).map(({ title }) => title),
    ["One", "Two"],
  );
});

test("a file that brings itself in is read once", () => {
  const texts = new Map([["a.tex", "x \\input{a} y"]]);
  assert.match(joinDocument("a.tex", texts).text, /^x .* y\n$/);
});

test("what a reader reads keeps its place and loses its commands", () => {
  const text =
    "The \\emph{mean} is $x = 2$ at 40\\,\\% \\cite{key}. % no\n\\begin{equation}a\\end{equation}";
  const document = joinDocument("a.tex", new Map([["a.tex", text]]));
  const prose = proseOf(document.visible);
  assert.equal(prose.length, document.visible.length);
  assert.equal(prose.replace(/\s+/g, " ").trim(), "The mean is at 40 % .");
  assert.match(proseOf(document.visible, { formulas: true }), /x = 2/);
  assert.equal(countWords(prose), 5);
});

test("the abstract as an environment or as a command", () => {
  for (const text of ["\\begin{abstract}one two\\end{abstract}", "\\abstract{one two}"]) {
    const span = abstractOf(text);
    assert.equal(text.slice(span?.from, span?.to), "one two");
  }
});
