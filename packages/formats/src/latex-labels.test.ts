import assert from "node:assert/strict";
import { test } from "node:test";
import { scanLabels } from "./latex-labels.js";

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
