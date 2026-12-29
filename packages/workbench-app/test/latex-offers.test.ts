import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  commandOffers,
  endOfRenamed,
  type Known,
  nameOffers,
  openArgument,
  openEnvironment,
  packagePlace,
  preambleFor,
  toSnippet,
} from "../src/renderer/viewers/manuscript/latex-offers.ts";

const says = (message: string) => ({ id: message, message });
const known = (text = "", more: Partial<Known> = {}): Known => ({
  pieces: [{ name: "table", says: says("Table with its caption"), needs: "booktabs", body: "x" }],
  commands: [
    { body: "\\textbf{‹1›}", says: says("Bold") },
    { body: "\\partial", says: says("Partial derivative"), sign: "∂" },
    { body: "\\citep{‹1›}", says: says("Citation in brackets"), needs: "natbib" },
    { body: "\\tableofcontents", says: says("Índice") },
  ],
  text,
  say: (words) => words.message ?? "",
  own: "In this manuscript",
  ...more,
});
const keys = (typed: string, text?: string, more?: Partial<Known>) =>
  commandOffers(typed, known(text, more)).map(({ key }) => key);

describe("what is offered after a backslash", () => {
  it("is found by its name and by what it is for, with or without accents", () => {
    assert.deepEqual(keys("tab"), ["table", "\\tableofcontents"]);
    assert.deepEqual(keys("bol"), ["\\textbf"]);
    assert.deepEqual(keys("indi"), ["\\tableofcontents"]);
    assert.deepEqual(keys("bo"), []);
  });
  it("puts first the command that is written whole", () => {
    assert.deepEqual(keys("par", "One \\par two"), ["\\par", "\\partial"]);
    assert.deepEqual(keys("table", "\\table", { pieces: known().pieces })[0], "\\table");
  });
  it("keeps a command that is whole before the longer ones, though the text has it nowhere else", () => {
    assert.deepEqual(keys("par"), ["\\par", "\\partial"]);
    assert.deepEqual(keys("R", "$x \\in \\R$"), ["\\R"]);
  });
  it("does not offer what a package that is loaded forbids", () => {
    const pieces = [{ name: "subfigures", says: says("Two"), needs: "subcaption", body: "x" }];
    assert.deepEqual(keys("subf", "", { pieces }), ["subfigures"]);
    assert.deepEqual(keys("subf", "\\usepackage{subfig}", { pieces }), []);
  });
  it("offers the commands of the text itself, and only the pieces before a letter is typed", () => {
    assert.deepEqual(keys("mean", "\\newcommand{\\meanlife}{3}"), ["\\meanlife"]);
    assert.deepEqual(keys("", "\\meanlife"), ["table"]);
  });
  it("offers the commands of a package for citations only where it is", () => {
    assert.deepEqual(keys("citep"), []);
    assert.deepEqual(keys("citep", "\\usepackage[round]{natbib}"), ["\\citep"]);
  });
  it("offers no piece when they are switched off", () => {
    assert.deepEqual(keys("tab", "", { pieces: [] }), ["\\tableofcontents"]);
  });
});

describe("what is typed between braces", () => {
  it("is an environment, a package, a label or a file", () => {
    assert.deepEqual(openArgument("  \\begin{fig"), { of: "environment", query: "fig" });
    assert.deepEqual(openArgument("\\usepackage[utf8]{a, b"), { of: "package", query: "b" });
    assert.deepEqual(openArgument("see \\eqref{"), { of: "label", query: "" });
    assert.deepEqual(openArgument("\\includegraphics[width=1cm]{f/a"), {
      of: "picture",
      query: "f/a",
    });
    assert.equal(openArgument("% \\begin{"), undefined);
    assert.equal(openArgument("\\begin{a}"), undefined);
    assert.equal(openArgument("\\textbf{"), undefined);
  });
  it("closes the environment that is open", () => {
    assert.equal(openEnvironment("\\begin{a}\n\\begin{b}\n\\end{b}\n"), "a");
    assert.equal(openEnvironment("% \\begin{a}\n"), undefined);
  });
  it("finds the end of an environment whose name is changed, and none for a new one", () => {
    const renamed = (text: string) => {
      const at = text.indexOf("|");
      const whole = text.replace("|", "");
      const end = endOfRenamed(whole, whole.lastIndexOf("\\begin", at), at);
      return end && `${whole.slice(0, end.offset)}*${whole.slice(end.offset + end.length)}`;
    };
    assert.equal(
      renamed("\\begin{a}\n\\begin{b|}\n\\begin{c}\\end{c}\n\\end{b}\n\\end{a}"),
      "\\begin{a}\n\\begin{b}\n\\begin{c}\\end{c}\n\\end{*}\n\\end{a}",
    );
    // The two have the same name.
    assert.equal(
      renamed("\\begin{a}\n\\begin{|}\n\\end{a}\n\\end{a}"),
      "\\begin{a}\n\\begin{}\n\\end{*}\n\\end{a}",
    );
    assert.equal(renamed("\\begin{a}\n\\begin{|}\n% \\end{b}\n\\end{a}"), undefined);
  });
  it("writes an environment with its end", () => {
    const [one] = nameOffers(
      "environment",
      "qu",
      [{ name: "quote", says: says("Words") }],
      (words) => words.message ?? "",
    );
    assert.equal(one?.body, "quote}\n\t‹1›\n\\end{quote}‹0›");
  });
});

describe("what is written", () => {
  it("keeps the marks of LaTeX apart from the places to fill in", () => {
    assert.equal(
      toSnippet("\\frac{‹1:a›}{‹2›} \\\\ $x$‹0›"),
      "\\\\frac{${1:a}\\}{$2\\} \\\\\\\\ \\$x\\$$0",
    );
    assert.equal(toSnippet("‹1:\\today›"), "${1:\\\\today}");
  });
  it("puts hyperref before cleveref", () => {
    const text = "\\documentclass{article}\n\\usepackage{a}\n\\usepackage[x]{cleveref}\n";
    const usual = text.length - 1;
    assert.equal(packagePlace("hyperref", text, usual), text.indexOf("\n\\usepackage[x]"));
    assert.equal(packagePlace("amsmath", text, usual), usual);
  });
  it("does not define a theorem twice", () => {
    const body = "\\end{theorem}";
    const has = "\\usepackage{amsthm}\n";
    assert.equal(preambleFor("amsthm", body, `${has}\\declaretheorem[name=T]{theorem}`), "");
    assert.equal(
      preambleFor("amsthm", body, `${has}\\input{macros}\n\\begin{document}`),
      "\n\\ifdefined\\theorem\\else\\newtheorem{theorem}{Theorem}\\fi",
    );
  });
  it("adds to the preamble only what is missing", () => {
    assert.equal(preambleFor("amsmath", "", "\\usepackage{mathtools}"), "");
    assert.equal(preambleFor("amsmath", "", "% \\usepackage{amsmath}"), "\n\\usepackage{amsmath}");
    assert.equal(
      preambleFor("amsthm", "\\end{theorem}", ""),
      "\n\\usepackage{amsthm}\n\\newtheorem{theorem}{Theorem}",
    );
    assert.equal(
      preambleFor("amsthm", "\\end{theorem}", "\\documentclass{beamer}\n\\usepackage{amsthm}"),
      "",
    );
  });
});
