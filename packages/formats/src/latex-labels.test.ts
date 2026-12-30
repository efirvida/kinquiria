import assert from "node:assert/strict";
import { test } from "node:test";
import { labelledText, scanFloats, scanLabels, statementsOf } from "./latex-labels.js";

const TEXT = [
  "\\section{Introduction}\\label{sec:intro}",
  "% \\label{hidden}",
  "\\begin{equation}\\label{eq:miner} D \\end{equation}",
  "\\begin{figure}\\begin{center}\\label{ fig:life }\\end{center}\\end{figure}",
  "See \\ref{fig:life}, \\eqref{eq:miner} and \\cref{sec:intro, tab:a}.",
].join("\n");

test("the labels of a text, each with what it names, its line and its place; comments are not read", () => {
  const { labels } = scanLabels(TEXT);
  assert.deepEqual(
    labels.map((label) => [label.name, label.kind, label.line]),
    [
      ["sec:intro", "section", 1],
      ["eq:miner", "equation", 3],
      ["fig:life", "figure", 4],
    ],
  );
  for (const label of labels) assert.equal(TEXT.slice(label.from, label.to), label.name);
});

test("a theorem is a statement, by its usual name or by the one that the document gives it", () => {
  const text = [
    "\\newtheorem{satz}{Satz}\\newtheorem{definition}{Definition}",
    "% \\newtheorem{hidden}{Hidden}",
    "\\begin{satz}[Miner]\\label{s:one} If \\begin{equation}\\label{eq:in} x \\end{equation} \\end{satz}",
    "\\begin{lemma}\\label{s:two} It holds. \\end{lemma}",
    "\\begin{definition}\\label{s:three} It is. \\end{definition}",
    "\\begin{folgt}\\label{s:four} It follows. \\end{folgt}",
  ].join("\n");
  assert.deepEqual(statementsOf(text), ["satz"]);
  assert.deepEqual(
    scanLabels(text, ["folgt"]).labels.map(({ name, kind }) => [name, kind]),
    [
      ["s:one", "statement"],
      ["eq:in", "equation"],
      ["s:two", "statement"],
      ["s:three", "section"],
      ["s:four", "statement"],
    ],
  );
  assert.equal(labelledText(text, "s:two"), "\\begin{lemma}\\label{s:two} It holds. \\end{lemma}");
});

test("what a label names goes to its own end, past what is inside it and what is commented out", () => {
  const theorem = [
    "\\begin{theorem}\\label {thm:a}",
    "For all x,",
    "% \\end{theorem} was here",
    "\\begin{equation}x^2 \\ge 0\\end{equation}",
    "\\begin{enumerate}\\item One\\end{enumerate}",
    "\\end{theorem}",
  ].join("\n");
  assert.equal(labelledText(`Before.\n${theorem}\nAfter.`, "thm:a"), theorem);
  const cases = "\\begin{equation}\\label{eq:c}\\begin{cases}1\\\\2\\end{cases}\\end{equation}";
  assert.equal(labelledText(`\\begin{document}${cases}\\end{document}`, "eq:c"), cases);
});

test("every name a reference command gives is a use of it, with its place", () => {
  const { refs } = scanLabels(TEXT);
  assert.deepEqual(
    refs.map((ref) => [ref.name, ref.line]),
    [
      ["fig:life", 5],
      ["eq:miner", 5],
      ["sec:intro", 5],
      ["tab:a", 5],
    ],
  );
  for (const ref of refs) assert.equal(TEXT.slice(ref.from, ref.to), ref.name);
});

test("the figures and tables of a text: their caption, what they draw, and which have a number", () => {
  const floats = scanFloats(
    [
      "% \\begin{figure}\\caption{Hidden}\\end{figure}",
      "\\begin{figure*}[t]",
      "  \\kqfigure[width=.9\\linewidth]{R-3f9a1c72}",
      "  \\caption[Short]{Life in \\textbf{batch}",
      "    two.}\\label{fig:life}",
      "\\end{figure*}",
      "\\begin{figure}",
      "  \\begin{subfigure}{.5\\linewidth}\\includegraphics{a.png}\\caption{Left}\\end{subfigure}",
      "  \\includegraphics[width=3cm]{figures/b}",
      "  \\caption{Both}",
      "\\end{figure}",
      "\\begin{table}\\caption*{No number}\\kqtable{R-6a2fd1b8}\\end{table}",
      "\\begin{table}\\begin{tabular}{l}x\\end{tabular}\\end{table}",
    ].join("\n"),
  );
  assert.deepEqual(floats, [
    {
      kind: "figure",
      line: 2,
      caption: "Life in batch two.",
      numbered: true,
      kept: ["R-3f9a1c72"],
      pictures: [],
    },
    {
      kind: "figure",
      line: 7,
      caption: "Both",
      numbered: true,
      kept: [],
      pictures: ["a.png", "figures/b"],
    },
    {
      kind: "table",
      line: 12,
      caption: "No number",
      numbered: false,
      kept: ["R-6a2fd1b8"],
      pictures: [],
    },
    { kind: "table", line: 13, numbered: false, kept: [], pictures: [] },
  ]);
});
