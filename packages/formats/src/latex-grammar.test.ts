import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GRAMMAR_COMMANDS } from "./latex-grammar.js";
import { KQ_MACROS, scanLatex } from "./latex-macros.js";

describe("what the grammar checker is told about the manuscript's LaTeX", () => {
  it("names every kq macro, with its optional-argument forms where it has them", () => {
    for (const [name, shape] of Object.entries(KQ_MACROS)) {
      assert.ok(GRAMMAR_COMMANDS[`\\${name}{}`], `\\${name}{}`);
      assert.equal(GRAMMAR_COMMANDS[`\\${name}[]{}`] !== undefined, shape.optional, name);
    }
  });
  it("names every citation command the scanner reads as one", () => {
    // The scanner and the checker agree on what a citation is: whatever the scanner finds a key in, the checker treats as a dummy word.
    for (const name of ["cite", "citep", "citet", "parencite", "textcite", "autocite", "nocite"]) {
      assert.deepEqual(scanLatex(`\\${name}{k}`).keys, ["k"], name);
      assert.equal(GRAMMAR_COMMANDS[`\\${name}{}`], "dummy", name);
      assert.equal(GRAMMAR_COMMANDS[`\\${name}[]{}`], "dummy", name);
    }
  });
  it("makes a label and a kept figure or table vanish, and a reference or a value a word", () => {
    assert.equal(GRAMMAR_COMMANDS["\\label{}"], "ignore");
    assert.equal(GRAMMAR_COMMANDS["\\kqfigure{}"], "ignore");
    assert.equal(GRAMMAR_COMMANDS["\\kqtable{}"], "ignore");
    assert.equal(GRAMMAR_COMMANDS["\\ref{}"], "dummy");
    assert.equal(GRAMMAR_COMMANDS["\\kqvalue{}"], "dummy");
  });
});
