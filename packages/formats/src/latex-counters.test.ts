import assert from "node:assert/strict";
import { test } from "node:test";
import { LatexCounters, turnsOf } from "./latex-counters.js";

test("the chapters of the front matter have no number, and each kind of appendix begins at A", () => {
  const counters = new LatexCounters();
  counters.turn("unnumbered");
  assert.equal(counters.heading(1), undefined);
  counters.turn("numbered");
  assert.equal(counters.heading(1), "1");
  assert.equal(counters.heading(2), "1.1");
  assert.equal(counters.heading(1), "2");
  counters.turn("letters");
  assert.equal(counters.heading(1), "A");
  assert.equal(counters.heading(2), "A.1");
  assert.equal(counters.float("figure"), "A.1");
  counters.turn("letters");
  assert.equal(counters.heading(1), "A");
  counters.turn("digits");
  assert.equal(counters.heading(1), "3");
});

test("figures and tables are counted in their chapter, or as the document says", () => {
  const counted = (text: string, level: number) => {
    const counters = new LatexCounters();
    counters.read(text);
    const first = counters.float("figure");
    counters.heading(level);
    counters.float("figure");
    const second = counters.float("figure");
    counters.heading(level);
    return [first, second, counters.float("figure"), counters.float("table")];
  };
  assert.deepEqual(counted("", 1), ["1", "1.2", "2.1", "2.1"]);
  assert.deepEqual(counted("", 2), ["1", "3", "4", "1"]);
  assert.deepEqual(counted("\\numberwithin{figure}{section}", 2), ["1", "1.2", "2.1", "1"]);
  assert.deepEqual(counted("\\counterwithout{figure}{chapter}", 1), ["1", "3", "4", "2.1"]);
  assert.deepEqual(counted("\\documentclass[12pt]{abntex2}", 1), ["1", "3", "4", "1"]);
});

test("the turns are read in order, and not in a comment", () => {
  assert.deepEqual(
    turnsOf("\\frontmatter\n% \\appendix\n\\mainmatter\n\\begin{anexosenv}\n\\end{anexosenv}"),
    [
      { turn: "unnumbered", line: 1 },
      { turn: "numbered", line: 3 },
      { turn: "letters", line: 4 },
      { turn: "digits", line: 5 },
    ],
  );
});

test("an article of the IEEE has its own numbers, and an appendix after the back matter has letters", () => {
  const ieee = new LatexCounters();
  ieee.read("\\documentclass[conference]{styles/IEEEtran}");
  for (let i = 0; i < 3; i++) ieee.heading(2);
  assert.equal(ieee.heading(2), "IV");
  assert.deepEqual([ieee.heading(3), ieee.heading(3), ieee.heading(4)], ["IV-A", "IV-B", "IV-B1"]);
  assert.deepEqual(
    [ieee.float("table"), ieee.float("table"), ieee.float("figure")],
    ["I", "II", "1"],
  );
  for (let i = 0; i < 5; i++) ieee.heading(2);
  assert.equal(ieee.heading(2), "X");
  const thesis = new LatexCounters();
  thesis.turn("unnumbered");
  thesis.turn("letters");
  assert.equal(thesis.heading(1), "A");
});

test("an appendix command that is defined, kept under another name or named in the preamble begins none", () => {
  const document = (preamble: string) =>
    `\\documentclass{article}\n${preamble}\n\\begin{document}\n\\section{One}\n\\appendix\n`;
  for (const preamble of [
    "\\let\\oldappendix\\appendix",
    "\\renewcommand{\\appendix}{\\par\\appendix}",
    "\\AtEndDocument{\\backmatter}",
  ])
    assert.deepEqual(turnsOf(document(preamble)), [{ turn: "letters", line: 5 }], preamble);
  assert.deepEqual(turnsOf("\\let\\old=\\frontmatter\n\\appendix"), [{ turn: "letters", line: 2 }]);
});
