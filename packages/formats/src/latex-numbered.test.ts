import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withNumbers, withPlainColumns } from "./latex-numbered.js";

const doc = (body: string, head = "") =>
  `\\documentclass{article}${head}\\begin{document}${body}\\end{document}`;
const inside = (text: string) =>
  text.slice(text.indexOf("\\begin{document}") + 16, text.lastIndexOf("\\end{document}"));
const numbered = (body: string, head?: string) => inside(withNumbers(doc(body, head)));

describe("numbers written in a LaTeX text", () => {
  it("counts the sections and writes what refers to them", () => {
    assert.equal(
      numbered(
        "\\section{A}\\section*{No}\\subsection{B}\\label{b}\\appendix\\section{C}\\label{c}\\ref{b} \\cref{c}",
      ),
      "\\section*{1. A}\\section*{No}\\subsection*{1.1. B}\\label{b}\\appendix\\section*{Appendix A. C}\\label{c}\\hyperref[b]{1.1} appendix~\\hyperref[c]{A}",
    );
  });

  it("counts equations as they are printed: by row, with those that have no number or their own", () => {
    assert.equal(
      numbered(
        "\\begin{equation}a\\label{x}\\end{equation}\\begin{align}b\\\\ c\\nonumber\\\\ \\begin{matrix}1\\\\2\\end{matrix}\\label{y}\\end{align}\\begin{equation}d\\tag{*}\\label{z}\\end{equation}\\eqref{x} \\Cref{x,y} \\ref{z}",
      ),
      "\\begin{equation}a \\qquad \\text{(1)}\\end{equation}\\begin{align}b \\qquad \\text{(2)}\\\\ c\\nonumber\\\\ \\begin{matrix}1\\\\2\\end{matrix} \\qquad \\text{(3)}\\end{align}\\begin{equation}d \\qquad \\text{(*)}\\end{equation}(1) Equations~(1) and (3) *",
    );
  });

  it("gives the equations of a group its number and a letter", () => {
    assert.match(
      numbered(
        "\\begin{subequations}\\label{g}\\begin{align}a\\label{a}\\\\b\\label{b}\\end{align}\\end{subequations}\\begin{equation}c\\label{c}\\end{equation}\\ref{g} \\ref{a} \\ref{b} \\ref{c}",
      ),
      /1 1a 1b 2$/,
    );
  });

  it("counts figures and tables apart, with their parts", () => {
    const text = numbered(
      "\\begin{figure}\\begin{subfigure}{1cm}\\caption{l}\\label{l}\\end{subfigure}\\begin{subfigure}{1cm}\\caption{r}\\label{r}\\end{subfigure}\\caption{Both}\\label{f}\\end{figure}\\begin{table}\\caption[short]{T}\\label{t}\\end{table}\\ref{f} \\ref{r} \\cref{t}",
    );
    assert.match(text, /\\caption\{\(a\) l\}.*\\caption\{\(b\) r\}/);
    assert.match(text, /\\caption\{\\textbf\{Figure 1\.\} Both\}/);
    assert.match(text, /\\caption\[short\]\{\\textbf\{Table 1\.\} T\}/);
    assert.ok(text.endsWith("\\hyperref[f]{1} \\hyperref[r]{1b} table~\\hyperref[t]{1}"));
  });

  it("counts again in each section or chapter when the document says so", () => {
    assert.match(
      numbered(
        "\\section{A}\\begin{equation}a\\end{equation}\\section{B}\\begin{equation}b\\label{b}\\end{equation}\\ref{b}",
        "\\numberwithin{equation}{section}",
      ),
      /2\.1$/,
    );
    const book = withNumbers(
      "\\documentclass{book}\\begin{document}\\chapter{A}\\section{B}\\label{b}\\begin{figure}\\caption{F}\\label{f}\\end{figure}\\ref{b} \\ref{f}\\end{document}",
    );
    assert.match(book, /\{1\.1\} \\hyperref\[f\]\{1\.1\}\\end/);
  });

  it("names them in the language of the document", () => {
    assert.match(
      numbered(
        "\\begin{figure}\\caption{F}\\label{f}\\end{figure}\\Cref{f}",
        "\\usepackage[spanish]{babel}",
      ),
      /Figura 1\..*Figura~\\hyperref\[f\]\{1\}$/,
    );
  });

  it("leaves what it does not count, and what is not text", () => {
    const body =
      "\\section{A}\\begin{enumerate}\\item\\label{i} x\\end{enumerate}\\ref{i} \\ref{nowhere} \\pageref{i}\n% \\section{no} \\label{no}\n\\verb|\\ref{i}|";
    assert.equal(numbered(body), body.replace("\\section{A}", "\\section*{1. A}"));
  });
});

it("a column of numbers is one to the right for a reader that does not know siunitx", () => {
  assert.equal(
    withPlainColumns("\\begin{tabular}{l S[table-format=3.1] S}\\begin{tabularx}{9cm}{XS}"),
    "\\begin{tabular}{l r r}\\begin{tabularx}{9cm}{Xr}",
  );
});
