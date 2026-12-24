import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { languageOf } from "../src/renderer/languages/index.ts";
import { namedPlaces } from "../src/renderer/languages/symbols.ts";

const places = (language: string, text: string) =>
  namedPlaces(language, text).map(({ line, level, name }) => `${line}:${level} ${name}`);

describe("the languages of the editor", () => {
  it("are told by the extension, whatever its case", () => {
    const ids = ["fit.R", "refs.bib", "project.yaml", "pixi.toml", "run.sh", "a.JL", "x.weird"];
    assert.deepEqual(
      ids.map((path) => languageOf(path).id),
      ["r", "bibtex", "yaml", "ini", "shell", "julia", "plaintext"],
    );
  });
});

describe("the places of a text that have a name", () => {
  it("headings of Markdown, not the ones inside code", () => {
    const text = "# One\n```\n# no\n```\n## Two ##\n#not";
    assert.deepEqual(places("markdown", text), ["1:0 One", "5:1 Two"]);
  });
  it("functions and classes", () => {
    const text = "class Fit:\n    def mean(self):\n        pass\nasync def año():";
    assert.deepEqual(places("python", text), ["1:0 Fit", "2:1 mean", "4:0 año"]);
    assert.deepEqual(places("r", "fit.sn <- function(x) x\ny = 2"), ["1:0 fit.sn"]);
    const julia = "function fit!(x)\nmutable struct Run\nf(x) = 2x\nf(x) == 2";
    assert.deepEqual(places("julia", julia), ["1:0 fit!", "2:0 Run", "3:0 f"]);
  });
  it("entries of the references and keys of a settings file", () => {
    assert.deepEqual(places("bibtex", "@article{karlsson2019,\n@comment{x"), ["1:0 karlsson2019"]);
    assert.deepEqual(places("yaml", "name: a\n  b: c\n- d: e\nlist:"), ["1:0 name", "4:0 list"]);
  });
});
