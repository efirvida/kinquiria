import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  commandOffers,
  type Known,
  nameOffers,
  openArgument,
  openEnvironment,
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
