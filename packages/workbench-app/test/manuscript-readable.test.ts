import assert from "node:assert/strict";
import { test } from "node:test";
import { type Block, readable } from "../src/renderer/viewers/manuscript/readable.ts";
import { changesSince } from "../src/renderer/viewers/shared/versions/changes.ts";

const TEXT = String.raw`\documentclass{article}
\title{Fatigue of joints}
\author{M. Alvarez}
\begin{document}
\maketitle
\begin{abstract}
Across 48 coupons the \emph{mean} life rose to 231~400 cycles. % a note to myself
\end{abstract}
\section{Introduction}\label{sec:intro}
Damage is a linear sum~\cite{okonkwo2019, miner} over load blocks,
see Figure~\ref{fig:one}.

\begin{itemize}
\item First, 20\% more.
\item Second.
\end{itemize}
\begin{figure}
\includegraphics{plot}
\caption{Life against load.}
\end{figure}
\begin{equation}
D = \sum n_i / N_i
\end{equation}
The end.
\end{document}
`;
const plain = (blocks: readonly Block[]) =>
  blocks.map(({ kind, segs }) => [
    kind,
    segs
      .map(({ text, mark }) =>
        mark === undefined ? text : mark.kind === "ins" ? `[+${text}]` : `[-${text}]`,
      )
      .join("")
      .trim(),
  ]);

test("a manuscript is read: headings, paragraphs, items, captions and equations, without its commands", () => {
  assert.deepEqual(plain(readable(TEXT)), [
    ["title", "Fatigue of joints"],
    ["authors", "M. Alvarez"],
    ["abstract", "Abstract"],
    ["text", "Across 48 coupons the mean life rose to 231\u00a0400 cycles."],
    ["heading", "Introduction"],
    [
      "text",
      "Damage is a linear sum\u00a0(okonkwo2019; miner) over load blocks, see Figure\u00a0fig:one.",
    ],
    ["item", "First, 20% more."],
    ["item", "Second."],
    ["text", "Life against load."],
    ["code", "D = \\sum n_i / N_i"],
    ["text", "The end."],
  ]);
});

test("a linked value and a source are read by what they say, and the authors by their names", () => {
  const text = TEXT.replace("231~400", "\\kqvalue{C-004/mean}").replace(
    "M. Alvarez",
    "M. Alvarez \\and J. Okafor",
  );
  const read = plain(
    readable(text, [], {
      value: (name) => (name === "C-004/mean" ? "231 400" : undefined),
      source: (key) => (key === "miner" ? "Miner, 1945" : undefined),
    }),
  );
  assert.equal(read[1]?.[1], "M. Alvarez, J. Okafor");
  assert.match(read[3]?.[1] ?? "", /rose to 231 400 cycles/);
  assert.match(read[5]?.[1] ?? "", /\(okonkwo2019; Miner, 1945\)/);
});

const compared = (from: string, to: string) => {
  const then = TEXT.replace(from, to);
  assert.notEqual(then, TEXT);
  const edits = changesSince(then, TEXT);
  let back = TEXT;
  for (const { from: a, to: b, text } of [...edits].reverse())
    back = back.slice(0, a) + text + back.slice(b);
  return {
    edits,
    back,
    then,
    marked: plain(readable(TEXT, edits)).filter(([, s]) => /\[[+-]/.test(s ?? "")),
  };
};

test("a word that changed is marked in its paragraph, and the edits bring the other version back", () => {
  const { marked, back, then } = compared("Across 48 coupons", "In our tests");
  assert.deepEqual(marked, [
    ["text", "[-In our tests][+Across 48 coupons] the mean life rose to 231\u00a0400 cycles."],
  ]);
  assert.equal(back, then);
});

test("words taken out of a paragraph, and a whole paragraph taken out, are read where they were", () => {
  assert.deepEqual(compared("The end.", "The end. The layup is robust.").marked, [
    ["text", "The end.[- The layup is robust.]"],
  ]);
  const whole = compared("The end.\n", "The end.\n\nThe layup is \\emph{robust}.\n").marked;
  assert.equal(whole.length, 1);
  assert.match(whole[0]?.[1] ?? "", /\[-\s*The layup is robust\./);
});

test("a change no paragraph shows is shown as it is written", () => {
  assert.deepEqual(compared("{article}", "{report}").marked, [["code", "[-report][+article]"]]);
  const markup = compared("\\emph{mean}", "\\textbf{mean}").marked;
  assert.deepEqual(markup, [["code", "[-textbf][+emph]"]]);
  const math = compared("\\sum n_i", "\\sum m_i").marked;
  assert.equal(math.length, 1);
  assert.match(math[0]?.[1] ?? "", /\[-m\]\[\+n\]/);
});

test("every change is shown once at least", () => {
  const then = TEXT.replace("First", "One")
    .replace("plot", "draw")
    .replace("Life", "Lives")
    .replace("joints}", "bonds}");
  const edits = changesSince(then, TEXT);
  const seen = new Set(
    readable(TEXT, edits).flatMap(({ segs }) => segs.flatMap(({ mark }) => (mark ? [mark.n] : []))),
  );
  assert.equal(seen.size, edits.length);
});

test("a text of a hundred pages is read in a moment", () => {
  const long = TEXT.replace(
    "The end.",
    "A paragraph of some words, with 20\\% more.\n\n".repeat(6000),
  );
  const start = performance.now();
  readable(long, changesSince(long.replace("First", "One"), long));
  assert.ok(performance.now() - start < 3000);
});
