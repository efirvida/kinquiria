import assert from "node:assert/strict";
import { test } from "node:test";
import { definitionsOf } from "./latex-definitions.js";
import { scanFloats } from "./latex-labels.js";
import { headingsOf, outlineOf, ownHeadings } from "./latex-outline.js";
import { latexLetters, readableLatex } from "./latex-text.js";

test("the letters with an accent are read however they are written, and no other command is touched", () => {
  for (const [written, read] of Object.entries({
    "Motivaci\\'on": "Motivación",
    "Energ\\'ia e\\'{o}lica": "Energía eólica",
    "energ\\'{\\i}a, energ\\'\\i a": "energía, energía",
    "Proj{\\'e}t fran\\c{c}ais, fran\\c cais": "Projét français, français",
    "S\\o ren Kierkeg{\\aa}rd, stra\\ss e": "Søren Kierkegård, straße",
    '\\"Uber \\v{S}koda, Erd\\H{o}s': "Über Škoda, Erdős",
    "\\textit{as it is} \\cite{x} \\over": "\\textit{as it is} \\cite{x} \\over",
  }))
    assert.equal(latexLetters(written), read);
});

test("a title is read with no commands: its words, its symbols, and nothing of what it carries", () => {
  for (const [written, read] of Object.entries({
    "Modelos. Modelo \\textit{k-$\\omega$-SST}": "Modelos. Modelo k-ω-SST",
    "Paso cr\\'itico \\(\\Delta t_{crit}\\)": "Paso crítico Δt_crit",
    "Kept 50\\% off\\label{sec:x}": "Kept 50% off",
    "\\texorpdfstring{$H_2$}{H2} in {DNA}~repair\\footnote{Thanks}": "H2 in DNA repair",
    "$\\xi=\\frac{\\|x\\|}{r}$": "ξ=‖x‖/r",
    "Two\\\\ lines \\emph{here}": "Two lines here",
  }))
    assert.equal(readableLatex(written), read);
});

test("what is in the definition of a command is not in the document", () => {
  const text = [
    "\\newcommand{\\collage}[2]{",
    "  \\begin{figure}\\includegraphics{#1}\\caption{#2}\\end{figure}",
    "}",
    "\\newenvironment{lesson}[1]{\\section{#1}}{\\clearpage}",
    "\\def\\old#1{\\chapter{#1}}",
    "\\begin{figure}\\includegraphics{a}\\caption{Real}\\end{figure}",
  ].join("\n");
  assert.deepEqual(
    definitionsOf(text).map(({ name }) => name),
    ["collage", "lesson", "old"],
  );
  assert.deepEqual(
    scanFloats(text).map(({ caption, line }) => [caption, line]),
    [["Real", 6]],
  );
  assert.deepEqual(outlineOf(text), []);
});

test("the titles that a person's own command makes are in the outline, also from another file", () => {
  const commands = [
    "\\newcommand{\\thetitle}[1]{\\cover{#1}\\addcontentsline{toc}{chapter}{#1}}",
    "\\newcommand{\\part*}{}",
    "\\newcommand\\lesson[2][x]{\\section[#1]{Lesson: #2}}",
    "\\newcommand{\\plain}[1]{\\textbf{#1}}",
  ].join("\n");
  const own = ownHeadings(definitionsOf(commands));
  assert.deepEqual([...own.keys()], ["thetitle", "lesson"]);
  assert.deepEqual(
    headingsOf("\\thetitle{The Dalmatian}\ntext \\plain{no}\n\\lesson[a]{One}", own),
    [
      { level: 1, title: "The Dalmatian", line: 1, numbered: false },
      { level: 2, title: "One", line: 3, numbered: true },
    ],
  );
});
