import assert from "node:assert/strict";
import { test } from "node:test";
import { outlineOf, titleOf } from "./latex-outline.js";

test("the outline lists part to subsubsection with their level and 1-based line", () => {
  const text = [
    "\\documentclass{book}",
    "\\begin{document}",
    "\\part{Background}",
    "\\chapter{Intro}",
    "\\section{Scope}",
    "text",
    "\\subsection{Aims}",
    "\\subsubsection{Detail}",
    "\\paragraph{ignored}",
    "\\end{document}",
  ].join("\n");
  assert.deepEqual(outlineOf(text), [
    { level: 0, title: "Background", line: 3 },
    { level: 1, title: "Intro", line: 4 },
    { level: 2, title: "Scope", line: 5 },
    { level: 3, title: "Aims", line: 7 },
    { level: 4, title: "Detail", line: 8 },
  ]);
});

test("commented lines and the commented tail of a line are skipped, an escaped percent is not a comment", () => {
  const text = [
    "% \\section{Gone}",
    "   %\\section{Also gone}",
    "\\section{Kept 50\\% off} % \\section{tail}",
  ].join("\n");
  assert.deepEqual(outlineOf(text), [{ level: 2, title: "Kept 50% off", line: 3 }]);
});

test("starred forms, optional short titles and nested braces read the full title", () => {
  const text = "\\section*{Preface}\n\\section[Short]{A {nested} title}\n\\chapter {Spaced}";
  assert.deepEqual(outlineOf(text), [
    { level: 2, title: "Preface", line: 1 },
    { level: 2, title: "A nested title", line: 2 },
    { level: 1, title: "Spaced", line: 3 },
  ]);
});

test("sectioning commands inside verbatim are not headings, and a longer name is not a heading", () => {
  const text = [
    "\\begin{verbatim}",
    "\\section{Not real}",
    "\\end{verbatim}",
    "\\sectionmark{x}",
    "\\section{Real}",
  ].join("\n");
  assert.deepEqual(outlineOf(text), [{ level: 2, title: "Real", line: 5 }]);
});

test("a heading without a closing brace on its line takes the rest of the line", () => {
  assert.deepEqual(outlineOf("\\section{Open"), [{ level: 2, title: "Open", line: 1 }]);
  assert.deepEqual(outlineOf("\\section"), []);
});

test("the title is read across lines, without comments, with line breaks as spaces", () => {
  const text = "% \\title{Old}\n\\title{Fatigue life\\\\\n  of joints % note\n}\n";
  assert.equal(titleOf(text), "Fatigue life of joints");
  assert.equal(titleOf("\\title[Short]{Long one}"), "Long one");
  assert.equal(titleOf("no title here"), undefined);
  assert.equal(titleOf("\\title{   }"), undefined);
});

test("a definition in a comment, with its brace open, hides nothing of what follows", () => {
  const titles = outlineOf(
    "\\section{A}\n% \\newcommand{\\foo}{\n\\section{B}\n\\newcommand{\\bar}{\\section{no}}\n\\section{C}",
  ).map(({ title }) => title);
  assert.deepEqual(titles, ["A", "B", "C"]);
});
