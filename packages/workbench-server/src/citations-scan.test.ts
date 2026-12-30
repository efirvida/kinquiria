import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { collectCitations, scanCitations, scanInputs } from "./citations-scan.js";

const keys = (text: string) => scanCitations(text).keys;

describe("the citation commands", () => {
  it("reads every command of natbib and biblatex in common use", () => {
    const text = String.raw`
\cite{a1} \citep{a2} \citet{a3} \parencite{a4} \textcite{a5} \autocite{a6} \nocite{a7}
\citealp{a8} \citeauthor{a9} \citeyear{a10} \Citep{a11} \Textcite{a12} \footcite{a13} \citet*{a14}
`;
    assert.deepEqual(
      keys(text),
      Array.from({ length: 14 }, (_, i) => `a${i + 1}`),
    );
  });

  it("takes starred forms, optional arguments (none, one, two) and spaces", () => {
    assert.deepEqual(
      keys(
        String.raw`\cite*{s1} \citep[see][p.~3]{s2} \parencite[12]{s3} \citet [x] {s4} \autocite*[a][b]{s5}`,
      ),
      ["s1", "s2", "s3", "s4", "s5"],
    );
  });

  it("splits several keys on commas, trimming spaces and line breaks, and lists each key once, in order of appearance", () => {
    assert.deepEqual(keys("\\cite{ b , a,\n c,,a} then \\citep{c,d}"), ["b", "a", "c", "d"]);
  });

  it("does not take other commands that begin alike", () => {
    assert.deepEqual(
      keys(String.raw`\citation{x} \citex{y} \citeauthorx{z} \cites{w}{v} \cite{ok}`),
      ["ok"],
    );
  });

  it("ignores comments, but not an escaped percent sign", () => {
    assert.deepEqual(
      keys("% \\cite{no}\n50\\% \\cite{yes} % \\cite{no2}\n\\cite{yes2}%tail\n\\cite{yes3}"),
      ["yes", "yes2", "yes3"],
    );
    // An even number of backslashes before % ends in a line break command, then a comment.
    assert.deepEqual(keys("a \\\\% \\cite{no}\n\\cite{yes}"), ["yes"]);
  });

  it("ignores verbatim environments and \\verb, however they are written", () => {
    const text = String.raw`\cite{a}
\begin{verbatim}
\cite{no1} % not a comment here
\end{verbatim}
\begin{lstlisting}[language=TeX]
\cite{no2}
\end{lstlisting}
\begin{minted}{latex}
\cite{no3}
\end{minted}
\begin{comment}
\cite{no4}
\end{comment}
\verb|\cite{no5}| \verb*+\cite{no6}+ \lstinline|\cite{no7}| \cite{b}`;
    assert.deepEqual(keys(text), ["a", "b"]);
  });

  it("a comment sign inside \\verb does not hide what follows on the line", () => {
    assert.deepEqual(keys("\\verb|%| \\cite{x}"), ["x"]);
  });

  it("reads \\nocite{*} as every source", () => {
    const scan = scanCitations("\\nocite{*} \\nocite{k}");
    assert.equal(scan.nociteAll, true);
    assert.deepEqual(scan.keys, ["k"]);
    assert.equal(scanCitations("\\cite{*}").nociteAll, false);
  });
});

describe("the files a manuscript brings in", () => {
  it("lists \\input, \\include and \\subfile arguments, not those in comments or verbatim", () => {
    assert.deepEqual(
      scanInputs(
        String.raw`\input{a} \include{chapters/b} \subfile{c.tex} % \input{no}
\begin{verbatim}\input{no2}\end{verbatim} \input {d}`,
      ),
      ["a", "chapters/b", "c.tex", "d"],
    );
  });
});

describe("collecting across files", () => {
  const project = () => {
    const root = mkdtempSync(join(tmpdir(), "scan-"));
    mkdirSync(join(root, "paper", "chapters"), { recursive: true });
    return root;
  };
  const put = (root: string, rel: string, text: string) => writeFileSync(join(root, rel), text);

  it("follows inputs relative to the manuscript, adding .tex, and reports what it could not read", async () => {
    const root = project();
    try {
      put(
        root,
        "paper/main.tex",
        "\\cite{m}\\input{chapters/one}\\include{chapters/two.tex}\\subfile{missing}\\input{../../outside}\n",
      );
      put(root, "paper/chapters/one.tex", "\\cite{o}\\input{chapters/deep}");
      put(root, "paper/chapters/deep.tex", "\\nocite{*}\\cite{d}");
      put(root, "paper/chapters/two.tex", "\\citep{t,m}");
      const found = await collectCitations(root, join(root, "paper", "main.tex"));
      assert.deepEqual(found.keys, ["m", "o", "d", "t"]);
      assert.equal(found.nociteAll, true);
      assert.deepEqual(found.notes, [
        "missing.tex: not found, so its citations are not read",
        "../../outside.tex: outside the project, so it is not read",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("collects the kq macros of every file with the file and line, and does not read the generated definitions as uses", async () => {
    const root = project();
    try {
      put(
        root,
        "paper/main.tex",
        "\\input{kq-generated/references}\n\\kqtable{R-00000001}\\input{chapters/one}\n\\kqvalue\n",
      );
      put(root, "paper/chapters/one.tex", "x\n\\kqfigure[width=1cm]{R-00000002}");
      mkdirSync(join(root, "paper", "kq-generated"));
      put(
        root,
        "paper/kq-generated/references.tex",
        "\\newcommand\\kqfigure[2][]{x}\\kqtable{R-0000000f}",
      );
      const found = await collectCitations(root, join(root, "paper", "main.tex"));
      assert.deepEqual(
        found.macros.map((m) => [m.macro, m.argument, m.file, m.line]),
        [
          ["kqtable", "R-00000001", "paper/main.tex", 2],
          ["kqfigure", "R-00000002", "paper/chapters/one.tex", 2],
        ],
      );
      assert.deepEqual(found.malformed, [{ macro: "kqvalue", file: "paper/main.tex", line: 3 }]);
      assert.deepEqual(found.inputs, ["kq-generated/references.tex", "chapters/one.tex"]);
      assert.deepEqual(found.notes, []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reads a file once and says so when files bring in each other", async () => {
    const root = project();
    try {
      put(root, "paper/main.tex", "\\input{a}\\cite{m}");
      put(root, "paper/a.tex", "\\input{b}\\cite{a}");
      put(root, "paper/b.tex", "\\input{a}\\input{main}\\cite{b}");
      const found = await collectCitations(root, join(root, "paper", "main.tex"));
      assert.deepEqual(found.keys, ["m", "a", "b"]);
      assert.deepEqual(found.notes, [
        "a.tex: already read (files bring each other in), so it is not read again",
        "main.tex: already read (files bring each other in), so it is not read again",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a symlink that leads out of the project, and a file that is not text", async () => {
    const root = project();
    const elsewhere = mkdtempSync(join(tmpdir(), "scan-out-"));
    try {
      put(elsewhere, "secret.tex", "\\cite{leak}");
      symlinkSync(join(elsewhere, "secret.tex"), join(root, "paper", "link.tex"));
      writeFileSync(join(root, "paper", "bin.tex"), Buffer.from([0xff, 0xfe, 0x00, 0x41]));
      put(root, "paper/main.tex", "\\input{link}\\input{bin}\\cite{m}");
      const found = await collectCitations(root, join(root, "paper", "main.tex"));
      assert.deepEqual(found.keys, ["m"]);
      assert.deepEqual(found.notes, [
        "link.tex: outside the project, so it is not read",
        "bin.tex: not UTF-8 text, so its citations are not read",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it("lists the sections in reading order, numbered as LaTeX does", async () => {
    const root = project();
    try {
      put(root, "paper/a.tex", "\\section{Methods}\n\\subsection{Coupons}\n\\subsection{Loads}\n");
      put(
        root,
        "paper/main.tex",
        "\\section{Introduction}\n\\section*{Thanks}\n\\input{a}\n\\section{Results}\n\\appendix\n\\section{Data}\n",
      );
      const { outline } = await collectCitations(root, join(root, "paper", "main.tex"));
      assert.deepEqual(
        outline.map(({ number, title, file, line }) => [number, title, file, line]),
        [
          ["1", "Introduction", "paper/main.tex", 1],
          [undefined, "Thanks", "paper/main.tex", 2],
          ["2", "Methods", "paper/a.tex", 1],
          ["2.1", "Coupons", "paper/a.tex", 2],
          ["2.2", "Loads", "paper/a.tex", 3],
          ["3", "Results", "paper/main.tex", 4],
          ["A", "Data", "paper/main.tex", 6],
        ],
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reads the files of a folder that the package import brings in, and theirs from there", async () => {
    const root = project();
    try {
      mkdirSync(join(root, "paper", "one", "deep"), { recursive: true });
      put(
        root,
        "paper/one/index.tex",
        "\\chapter{One}\n\\input{more}\n\\input{shared}\n\\subimport{deep}{end}\n",
      );
      put(root, "paper/one/more.tex", "\\section{More}\n");
      put(root, "paper/one/deep/end.tex", "\\section{End}\n");
      put(root, "paper/shared.tex", "\\section{Shared}\n");
      put(root, "paper/main.tex", "\\import{one/}{index}\n");
      const { outline, notes } = await collectCitations(root, join(root, "paper", "main.tex"));
      assert.deepEqual(notes, []);
      assert.deepEqual(
        outline.map(({ number, title, file }) => [number, title, file]),
        [
          ["1", "One", "paper/one/index.tex"],
          ["1.1", "More", "paper/one/more.tex"],
          ["1.2", "Shared", "paper/shared.tex"],
          ["1.3", "End", "paper/one/deep/end.tex"],
        ],
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
