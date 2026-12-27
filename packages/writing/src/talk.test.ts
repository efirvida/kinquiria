import assert from "node:assert/strict";
import { test } from "node:test";
import { talkOf } from "./talk.js";

const MANUSCRIPT = String.raw`% !TEX program = xelatex
\documentclass[12pt]{article}
\usepackage[margin=2cm]{geometry}
\usepackage{amsmath,hyperref,booktabs}
\usepackage[dvipsnames]{xcolor}
\newcommand{\life}[1]{N_{#1}}
\renewcommand{\baselinestretch}{2}
\input{kq-generated/references}
\title{Fatigue of \emph{bonded} joints\thanks{Funded.}}
\author{M. Alvarez}
\date{2026}
\begin{document}
\maketitle
\begin{abstract}Not shown \kqvalue{C-1/a}.\end{abstract}
\section{Introduction}\label{sec:i}
Joints fail early, e.g. in blades \cite{okonkwo}. Nobody knows why.
% A note of mine.

Rules use constant loads. They are old.
\section{Results of $\life{f}$}
The mean life was \kqvalue{C-1/mean}~cycles (Eq.~\eqref{eq:n}). It grew (Fig.~\ref{fig:life}).
\begin{equation}\label{eq:n} D = 1 \end{equation}
\begin{figure*}[htbp]
  \centering
  \kqfigure[width=.9\linewidth]{R-00000001}
  \caption{Life by batch}\label{fig:life}
\end{figure*}
\subsection{Scatter}
\begin{itemize}
  \item The scatter was \kqvalue{C-1/sd} (Fig.~\ref{fig:life}).
  \item Nothing else.
\end{itemize}
\begin{table}[t]\caption{Fit}\kqtable{R-00000002}\end{table}
\section*{Acknowledgements}
Thanks to all.
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`;

test("slides take the sentences with a number of the project, the figures and the tables, and keep the macros", () => {
  const talk = talkOf({ text: MANUSCRIPT }, { kind: "slides", name: "main.tex" });
  assert.ok(talk);
  const { tex, ...counts } = talk;
  assert.deepEqual(counts, { sections: 2, figures: 1, tables: 1, results: 2 });
  assert.match(tex, /^% !TEX program = xelatex\n/);
  assert.match(tex, /\\documentclass\[aspectratio=169,xcolor=\{dvipsnames\}\]\{beamer\}/);
  assert.match(tex, /\\usepackage\{amsmath,booktabs\}/);
  assert.match(tex, /\\newcommand\{\\life\}\[1\]\{N_\{#1\}\}/);
  assert.match(tex, /\\input\{kq-generated\/references\}/);
  assert.doesNotMatch(
    tex,
    /geometry|hyperref|baselinestretch|Not shown|Thanks|Funded|A note of mine/,
  );
  assert.ok(tex.includes("\\title{Fatigue of \\emph{bonded} joints}"));
  assert.ok(tex.includes("\\begin{frame}{Results of $\\life{f}$}"));
  // What is not in the slides is not pointed at; what is, stays.
  assert.ok(tex.includes("\\item The mean life was \\kqvalue{C-1/mean}~cycles.\n"));
  assert.ok(tex.includes("\\item The scatter was \\kqvalue{C-1/sd} (Fig.~\\ref{fig:life}).\n"));
  assert.doesNotMatch(tex, /Nothing else|It grew/);
  // With no number, how its paragraphs begin.
  assert.ok(tex.includes("\\item Joints fail early, e.g. in blades \\cite{okonkwo}.\n"));
  assert.ok(tex.includes("\\item Rules use constant loads.\n"));
  assert.doesNotMatch(tex, /Nobody knows/);
  assert.match(
    tex,
    /\\begin\{figure\}\n[\s\S]*\\kqfigure\[width=\\linewidth,height=0\.60\\textheight,keepaspectratio\]\{R-00000001\}/,
  );
  assert.match(tex, /\\fitted\{\\kqtable\{R-00000002\}\}/);
  assert.match(tex, /\\bibliographystyle\{plain\}\n\s*\\bibliography\{refs\}/);
});

test("a poster has the same in columns, and nothing in it floats", () => {
  const tex = talkOf({ text: MANUSCRIPT }, { kind: "poster", name: "main.tex" })?.tex ?? "";
  assert.match(tex, /\\begin\{multicols\}\{3\}/);
  assert.match(tex, /\\section\*\{Introduction\}/);
  assert.match(tex, /\\begin\{inplace\}\{figure\}/);
  assert.doesNotMatch(tex, /\\begin\{(?:figure|table|frame)/);
});

test("a text with no section has nothing to show", () => {
  assert.equal(
    talkOf(
      { text: "\\documentclass{article}\\begin{document}Hello there.\\end{document}" },
      { kind: "slides", name: "a.tex" },
    ),
    undefined,
  );
});

test("a formula stays whole in the sentence that brings it in, and the list of works is not a sentence", () => {
  const text = String.raw`\documentclass{article}
\begin{document}
\section{Model}
The relation is written as
\begin{equation}
  B = a\,M^{b}.

  \label{eq:b}
\end{equation}

where $M$ is the mass. It is old.

It holds as in
\[ a = 1 \]

for each group~\cite{one}. Not this.

\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`;
  const { tex } = talkOf({ text }, { kind: "slides", name: "a.tex" }) ?? { tex: "" };
  const items = [...tex.matchAll(/\\item (.*)/g)].map(([, item]) => item);
  assert.equal(items.length, 2);
  assert.match(
    items[0] ?? "",
    /^The relation is written as \\begin\{equation\} B = a.*\\end\{equation\} where \$M\$ is the mass\.$/,
  );
  assert.match(items[1] ?? "", /^It holds as in \\\[ a = 1 \\\] for each group~\\cite\{one\}\.$/);
  assert.equal(tex.match(/\\bibliography\{refs\}/g)?.length, 1);
});
