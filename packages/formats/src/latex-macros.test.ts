import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KQ_MACROS, maskHidden, openCitation, scanLatex } from "./latex-macros.js";

const keys = (text: string) => scanLatex(text).keys;

describe("what LaTeX does not read", () => {
  it("masks comments, verbatim environments and \\verb, keeping every offset and line break", () => {
    const text =
      "a % c\\cite{x}\n\\verb|\\cite{y}| \\begin{verbatim}\n\\cite{z}\n\\end{verbatim}b\\%c";
    const masked = maskHidden(text);
    assert.equal(masked.length, text.length);
    assert.equal(masked.split("\n").length, text.split("\n").length);
    assert.doesNotMatch(masked, /cite/);
    assert.ok(masked.startsWith("a "));
    assert.ok(masked.endsWith("b\\%c"));
  });
});

describe("the citation commands", () => {
  it("reads natbib and biblatex commands, starred forms and optional arguments", () => {
    assert.deepEqual(
      keys(
        String.raw`\cite*{s1} \citep[see][p.~3]{s2} \parencite[12]{s3} \citet [x] {s4} \Textcite{s5} \nocite{s6}`,
      ),
      ["s1", "s2", "s3", "s4", "s5", "s6"],
    );
  });
  it("does not take commands that only begin alike", () => {
    assert.deepEqual(
      keys(String.raw`\citation{x} \citex{y} \cites{w}{v} \kqcite{R-00000000} \cite{ok}`),
      ["ok"],
    );
  });
  it("gives each use its command, keys and 1-based line and column", () => {
    const { cites } = scanLatex("one\n  \\citep[p.~1]{a, b}");
    assert.equal(cites.length, 1);
    assert.deepEqual(
      {
        command: cites[0]?.command,
        keys: cites[0]?.keys,
        line: cites[0]?.line,
        column: cites[0]?.column,
      },
      { command: "citep", keys: ["a", "b"], line: 2, column: 3 },
    );
  });
  it("reads \\nocite{*} as every source", () => {
    assert.equal(scanLatex("\\nocite{*}").nociteAll, true);
    assert.equal(scanLatex("\\cite{*}").nociteAll, false);
  });
});

describe("the files a manuscript brings in", () => {
  it("names \\input, \\include and \\subfile, as written, with their lines", () => {
    const { inputs } = scanLatex("\\input{a}\n\\include { b/c }\n% \\input{no}\n\\subfile{d.tex}");
    assert.deepEqual(
      inputs.map((i) => [i.command, i.name, i.line]),
      [
        ["input", "a", 1],
        ["include", "b/c", 2],
        ["subfile", "d.tex", 4],
      ],
    );
  });
});

describe("the kq macros", () => {
  it("lists the five macros of ADR-0068 decision 3", () => {
    assert.deepEqual(Object.keys(KQ_MACROS).sort(), [
      "kqcaption",
      "kqcite",
      "kqfigure",
      "kqtable",
      "kqvalue",
    ]);
  });
  it("reads each with its optional argument, argument and position", () => {
    const text = String.raw`\kqfigure[width=.9\linewidth]{R-1a2b3c4d}
\caption{\kqcaption{R-1a2b3c4d}} \kqtable{R-00000001} \kqvalue{C-004/mean} \kqcite[see]{R-00000002}`;
    const { macros } = scanLatex(text);
    assert.deepEqual(
      macros.map((m) => [m.macro, m.optional, m.argument, m.line]),
      [
        ["kqfigure", String.raw`width=.9\linewidth`, "R-1a2b3c4d", 1],
        ["kqcaption", undefined, "R-1a2b3c4d", 2],
        ["kqtable", undefined, "R-00000001", 2],
        ["kqvalue", undefined, "C-004/mean", 2],
        ["kqcite", "see", "R-00000002", 2],
      ],
    );
    const first = macros[0];
    assert.equal(
      text.slice(first?.start, first?.end),
      String.raw`\kqfigure[width=.9\linewidth]{R-1a2b3c4d}`,
    );
    assert.equal(text.slice(first?.argumentStart, first?.argumentEnd), "R-1a2b3c4d");
  });
  it("allows braces inside the optional argument and spaces between the parts", () => {
    const { macros } = scanLatex("\\kqfigure [ width={.5\\linewidth} ] { R-1a2b3c4d }");
    assert.equal(macros.length, 1);
    assert.equal(macros[0]?.optional?.trim(), "width={.5\\linewidth}");
    assert.equal(macros[0]?.argument, "R-1a2b3c4d");
  });
  it("skips comments, verbatim and \\verb", () => {
    const text =
      "% \\kqfigure{R-00000000}\n\\verb|\\kqtable{R-00000001}|\n\\begin{lstlisting}\n\\kqvalue{a/b}\n\\end{lstlisting}\n\\kqtable{R-00000002}";
    assert.deepEqual(
      scanLatex(text).macros.map((m) => m.argument),
      ["R-00000002"],
    );
  });
  it("does not take a longer name, nor an internal \\kq@ macro", () => {
    assert.equal(
      scanLatex("\\kqfigures{R-00000000} \\kq@bad{a}{b} \\kqfigure@x{R-00000000}").macros.length,
      0,
    );
  });
  it("reports a use without an argument, or with an optional argument its macro does not take, as malformed", () => {
    const scan = scanLatex("\\kqtable \\kqvalue[x]{a/b} \\kqfigure[2][]{x}\n\\kqcaption");
    assert.equal(scan.macros.length, 0);
    assert.deepEqual(
      scan.malformed.map((m) => [m.macro, m.line]),
      [
        ["kqtable", 1],
        ["kqvalue", 1],
        ["kqfigure", 1],
        ["kqcaption", 2],
      ],
    );
  });
});

describe("where a citation list opens in the editor", () => {
  it("opens after the brace of a cite command and takes what follows the last comma", () => {
    assert.deepEqual(openCitation("Damage~\\cite{"), { from: 13, query: "" });
    assert.deepEqual(openCitation("\\cite{a,b, ne"), { from: 11, query: "ne" });
    assert.equal(openCitation("\\textcite[p.~3]{a")?.query, "a");
  });
  it("stays closed after the brace, in another command, or in a comment", () => {
    assert.equal(openCitation("\\cite{a} and"), undefined);
    assert.equal(openCitation("see \\ref{fig"), undefined);
    assert.equal(openCitation("% \\cite{"), undefined);
    assert.equal(openCitation("\\cite{a % c"), undefined);
    assert.equal(openCitation("\\kqfigure{R-"), undefined);
  });
  it("is not fooled by an escaped percent sign", () => {
    assert.deepEqual(openCitation("100\\% of \\cite{x"), { from: 15, query: "x" });
  });
});

describe("the bibliography commands", () => {
  const files = (text: string) => scanLatex(text).bibliographies.flatMap((use) => use.files);
  it("reads \\bibliography names (as .bib files) and \\addbibresource files, with options and lists", () => {
    assert.deepEqual(files("\\bibliography{refs}"), ["refs.bib"]);
    assert.deepEqual(files("\\bibliography{a, b/c}"), ["a.bib", "b/c.bib"]);
    assert.deepEqual(files("\\addbibresource{refs.bib}"), ["refs.bib"]);
    assert.deepEqual(files("\\addbibresource[location=local]{refs.bib}"), ["refs.bib"]);
  });
  it("does not read a comment, a verbatim, or \\bibliographystyle", () => {
    assert.deepEqual(files("% \\bibliography{refs}\n\\bibliographystyle{plain}"), []);
    assert.deepEqual(files("\\verb|\\bibliography{refs}|"), []);
  });
});
