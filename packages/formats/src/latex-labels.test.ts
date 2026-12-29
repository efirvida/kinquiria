import assert from "node:assert/strict";
import { test } from "node:test";
import { scanFloats, scanLabels } from "./latex-labels.js";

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
      caption: "Life in \\textbf{batch} two.",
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
