import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFINITIONS_INPUT,
  definitionsPlace,
  hasDocument,
  inputsDefinitions,
  KQ_MACROS,
  type KqMacroName,
  lineForBlock,
  maskHidden,
  openCitation,
  openKqMacro,
  scanLatex,
  shownBeside,
  withoutComments,
  writeInsertion,
  writeMacro,
  writtenValueEnd,
} from "./latex-macros.js";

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

describe("a text without its comments", () => {
  it("drops a line that is only a comment and keeps the % that hides a line break", () => {
    assert.equal(
      withoutComments("one % secret\n  % a line\ntwo 5\\% more\n%last"),
      "one %\ntwo 5\\% more\n",
    );
  });
  it("leaves what is printed as it is, and the line that names the engine", () => {
    const text =
      "% !TEX program = xelatex\n\\verb|50% x|\n\\begin{verbatim}\n% shown\n\\end{verbatim}\n";
    assert.equal(withoutComments(text), text);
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
  it("lists the macros of ADR-0068 decision 3", () => {
    assert.deepEqual(Object.keys(KQ_MACROS).sort(), [
      "kqcaption",
      "kqcite",
      "kqfigure",
      "kqnote",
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

describe("what the editor writes, the scanner reads back", () => {
  const only = (text: string) => {
    const scan = scanLatex(text);
    assert.deepEqual(scan.malformed, []);
    return scan.macros;
  };
  it("a figure is a figure environment holding \\kqfigure and \\kqcaption of one id, with a label", () => {
    const text = writeInsertion({ kind: "figure", id: "R-3f9a1c72" });
    assert.equal(
      text,
      "\\begin{figure}[t]\n  \\centering\n  \\kqfigure[width=.9\\linewidth]{R-3f9a1c72}\n  \\caption{\\kqcaption{R-3f9a1c72}}\\label{fig:R-3f9a1c72}\n\\end{figure}",
    );
    const found = only(text);
    assert.deepEqual(
      found.map((m) => [m.macro, m.argument, m.optional]),
      [
        ["kqfigure", "R-3f9a1c72", "width=.9\\linewidth"],
        ["kqcaption", "R-3f9a1c72", undefined],
      ],
    );
    assert.equal(found[0]?.line, 3);
  });
  it("a table is a table environment holding \\kqcaption and \\kqtable", () => {
    const text = writeInsertion({ kind: "table", id: "R-6a2fd1b8" });
    assert.equal(
      text,
      "\\begin{table}[t]\n  \\centering\n  \\caption{\\kqcaption{R-6a2fd1b8}}\\label{tab:R-6a2fd1b8}\n  \\kqtable{R-6a2fd1b8}\n\\end{table}",
    );
    assert.deepEqual(
      only(text).map((m) => [m.macro, m.argument]),
      [
        ["kqcaption", "R-6a2fd1b8"],
        ["kqtable", "R-6a2fd1b8"],
      ],
    );
  });
  it("a value keeps the slash between entity and field, and a dotted field", () => {
    for (const [entity, field] of [
      ["C-004", "mean"],
      ["C-007", "interface_count"],
      ["R-0001", "result.deep.sd"],
      ["a b", "c/d"],
    ] as const) {
      const text = writeInsertion({ kind: "value", entity, field });
      assert.equal(text, `\\kqvalue{${entity}/${field}}`);
      const [use] = only(`before ${text} after`);
      assert.equal(use?.argument, `${entity}/${field}`);
      assert.equal(use?.macro, "kqvalue");
    }
    // One read from a figure says how sure it is and whose it is, and both numbers are read back.
    const estimate = writeInsertion({
      kind: "value",
      entity: "V-1a2b3c4d",
      field: "value",
      beside: { spread: "±" },
      credit: "read from Figure 5 of~\\cite{wang2022}",
    });
    assert.equal(
      estimate,
      "\\kqvalue{V-1a2b3c4d/value}~$\\pm$~\\kqvalue{V-1a2b3c4d/uncertainty} (read from Figure 5 of~\\cite{wang2022})",
    );
    assert.equal(scanLatex(estimate).macros.length, 2);
    const beside = { unit: "m s^-1", spread: "se", interval: { level: "95" }, n: true } as const;
    assert.equal(
      writeInsertion({ kind: "value", entity: "V-1", field: "value", beside }),
      "\\kqvalue{V-1/value}~m~s$^{-1}$ (SE~\\kqvalue{V-1/uncertainty}, 95\\% CI \\kqvalue{V-1/low} to \\kqvalue{V-1/high}, $n$~=~\\kqvalue{V-1/n})",
    );
    assert.equal(
      shownBeside(
        { ...beside, language: "es" },
        { uncertainty: "0.9", low: "1", high: "3", n: "16" },
      ),
      " m s^-1 (EE 0.9, IC del 95% 1 a 3, n = 16)",
    );
    assert.equal(shownBeside({ interval: {} }, { low: "1", high: "3" }), " (interval 1 to 3)");
  });
  it("a passage is \\kqcite{id}, with the note as the optional argument when there is one", () => {
    assert.equal(writeInsertion({ kind: "passage", id: "R-b7d2e905" }), "\\kqcite{R-b7d2e905}");
    const withNote = writeInsertion({
      kind: "passage",
      id: "R-b7d2e905",
      note: "p.~12, Fig. {[3]}",
    });
    assert.equal(withNote, "\\kqcite[p.~12, Fig. {[3]}]{R-b7d2e905}");
    const [use] = only(withNote);
    assert.deepEqual([use?.optional, use?.argument], ["p.~12, Fig. {[3]}", "R-b7d2e905"]);
  });
  it("what cannot be read back is refused, not written: a brace, a percent sign, a line break, nothing", () => {
    for (const id of ["", "R-1}", "R-{1", "R-1%", "R-1\nx", "R-1\\x"])
      assert.throws(() => writeMacro("kqtable", id), RangeError, JSON.stringify(id));
    assert.throws(() => writeMacro("kqtable", "R-1", "no optional here"), RangeError);
    assert.throws(() => writeMacro("kqcite", "R-1", "a]b}"), RangeError);
    assert.throws(() => writeMacro("kqcite", "R-1", "100%"), RangeError);
    assert.throws(() => writeMacro("kqcite", "R-1", "ends with \\"), RangeError);
    assert.throws(() => writeMacro("kqcite", "R-1", "line\nbreak"), RangeError);
    assert.throws(() => writeInsertion({ kind: "value", entity: "", field: "x" }), RangeError);
    assert.throws(() => writeInsertion({ kind: "value", entity: "a", field: "" }), RangeError);
  });
  it("every macro of KQ_MACROS written is read back as that macro, with and without its optional argument", () => {
    for (const [name, shape] of Object.entries(KQ_MACROS) as [
      KqMacroName,
      { optional: boolean },
    ][]) {
      const bare = only(writeMacro(name, "X-1"));
      assert.deepEqual(
        [bare[0]?.macro, bare[0]?.argument, bare[0]?.optional],
        [name, "X-1", undefined],
      );
      if (!shape.optional) continue;
      const opt = only(writeMacro(name, "X-1", "a=1,b={2}"));
      assert.deepEqual(
        [opt[0]?.macro, opt[0]?.optional, opt[0]?.argument],
        [name, "a=1,b={2}", "X-1"],
      );
    }
  });
});

describe("the line that inputs the definitions", () => {
  const doc = (preamble: string) =>
    `\\documentclass{article}\n${preamble}\\begin{document}\nHi\n\\end{document}\n`;
  it("goes after the last \\usepackage of the preamble, before \\begin{document}", () => {
    const text = doc("\\usepackage{graphicx}\n\\usepackage{natbib}\n\n\\title{T}\n");
    const place = definitionsPlace(text);
    assert.deepEqual(place, {
      offset: text.indexOf("\\usepackage{natbib}") + "\\usepackage{natbib}".length,
      line: 4,
    });
    const edited = `${text.slice(0, place?.offset)}\n${DEFINITIONS_INPUT}${text.slice(place?.offset)}`;
    assert.equal(
      scanLatex(edited).inputs.some((i) => i.name === "kq-generated/references"),
      true,
    );
    assert.equal(edited.split("\n")[3], DEFINITIONS_INPUT);
  });
  it("goes after \\documentclass when the preamble has no package", () => {
    const text = doc("");
    assert.deepEqual(definitionsPlace(text), {
      offset: "\\documentclass{article}".length,
      line: 2,
    });
  });
  it("ignores a \\usepackage in a comment and the text after \\begin{document}", () => {
    const text =
      "\\documentclass{article}\n% \\usepackage{x}\n\\usepackage{a}\n\\begin{document}\n\\usepackage{late}\n\\end{document}\n";
    assert.equal(definitionsPlace(text)?.line, 4);
  });
  it("has no place in a file with no \\begin{document}: a part of a manuscript", () => {
    assert.equal(definitionsPlace("\\section{Methods}\nText \\kqfigure{R-00000000}\n"), undefined);
    assert.equal(hasDocument("\\section{Methods}\n"), false);
    assert.equal(hasDocument("% \\begin{document}\n"), false);
    assert.equal(hasDocument("\\begin{document}\n"), true);
  });
  it("is recognised as input when the file already has it", () => {
    assert.equal(inputsDefinitions(doc("\\input{kq-generated/references}\n")), true);
    assert.equal(inputsDefinitions(doc("\\input{./kq-generated/references.tex}\n")), true);
    assert.equal(inputsDefinitions(doc("% \\input{kq-generated/references}\n")), false);
    assert.equal(inputsDefinitions(doc("")), false);
  });
});

describe("where a kq macro's argument is being typed", () => {
  it("opens inside the brace of each macro, with what has been typed", () => {
    assert.deepEqual(openKqMacro("  \\kqfigure{"), { macro: "kqfigure", from: 12, query: "" });
    assert.deepEqual(openKqMacro("x \\kqvalue{C-0"), { macro: "kqvalue", from: 11, query: "C-0" });
    assert.deepEqual(openKqMacro("\\caption{\\kqcaption{R-3f"), {
      macro: "kqcaption",
      from: 20,
      query: "R-3f",
    });
    assert.equal(openKqMacro("\\kqtable{R-1")?.macro, "kqtable");
  });
  it("takes the optional argument of a macro that has one, closed", () => {
    assert.deepEqual(openKqMacro("\\kqfigure[width=.9\\linewidth]{R-"), {
      macro: "kqfigure",
      from: 30,
      query: "R-",
    });
    assert.equal(openKqMacro("\\kqcite [p.~3] {")?.macro, "kqcite");
  });
  it("stays closed after the brace closes, in a comment, for another command or a macro that only begins alike", () => {
    assert.equal(openKqMacro("\\kqfigure{R-00000000}"), undefined);
    assert.equal(openKqMacro("% \\kqfigure{R-"), undefined);
    assert.equal(openKqMacro("\\kqfigurex{R-"), undefined);
    assert.equal(openKqMacro("\\cite{ab"), undefined);
  });
});

describe("a table read from a figure of a paper", () => {
  it("says so in its caption, and cites the paper", () => {
    const text = writeInsertion({
      kind: "table",
      id: "R-6a2fd1b8",
      credit: "read from Figure 5 of~\\cite{wang2022}",
    });
    assert.match(
      text,
      /\\caption\{\\kqcaption\{R-6a2fd1b8\}, read from Figure 5 of~\\cite\{wang2022\}\}\\label/,
    );
    assert.deepEqual(keys(text), ["wang2022"]);
  });

  it("goes before the references when the caret is where nothing is printed, and stays at the caret otherwise", () => {
    const text = [
      "\\documentclass{article}",
      "% \\begin{document}",
      "\\begin{document}",
      "Words.",
      "\\bibliography{refs}",
      "\\end{document}",
      "",
    ].join("\n");
    assert.equal(lineForBlock(text, 0), 5);
    assert.equal(lineForBlock(text, text.length), 5);
    assert.equal(lineForBlock(text, text.indexOf("Words")), undefined);
    assert.equal(lineForBlock(text.replace("\\bibliography{refs}\n", ""), 0), 5);
    assert.equal(lineForBlock("A chapter.", 0), undefined);
  });
});

describe("where what was written with a number ends", () => {
  const macro = "\\kqvalue{V-1/value}";
  const end = (text: string, said: { unit?: string; credit?: string } = {}) =>
    text.slice(0, writtenValueEnd(text, macro.length, "V-1", said));
  it("takes every number of the same record that was written beside it", () => {
    for (const beside of [
      { n: true },
      { spread: "se", n: true },
      { spread: "±", unit: "MPa" },
      { unit: "MPa", interval: { level: "95" }, n: true },
    ] as const) {
      const written = writeInsertion({ kind: "value", entity: "V-1", field: "value", beside });
      assert.equal(end(`${written} and more (see \\kqvalue{V-1/n})`, { unit: "MPa" }), written);
    }
  });
  it("takes the credit of an estimate", () => {
    const credit = "read from Figure 5 of~\\cite{wang2022}";
    const written = writeInsertion({ kind: "value", entity: "V-1", field: "value", credit });
    assert.equal(end(`${written} (as said)`, { credit }), written);
  });
  it("leaves what is of another record, and the words of the person", () => {
    assert.equal(end(`${macro} ($n$~=~\\kqvalue{V-2/n})`), macro);
    assert.equal(end(`${macro}~MPa (in all)`), macro);
    assert.equal(end(`${macro} (see Table 2)`, { unit: "MPa" }), macro);
  });
});
