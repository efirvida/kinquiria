import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LANGUAGES, languageOf } from "../src/renderer/languages/index.ts";
import { latex } from "../src/renderer/languages/latex.ts";

describe("the language registry", () => {
  it("picks a language by extension and falls back to plain text", () => {
    assert.equal(languageOf("data/batch-notes.txt").id, "plaintext");
    assert.equal(languageOf("data/batch-notes.txt").label, "Plain text");
    assert.equal(languageOf("notes/readme.md").id, "markdown");
    assert.equal(languageOf("a/b/config.JSON").id, "json");
    assert.equal(languageOf("run.py").id, "python");
    assert.equal(languageOf("sections/results.tex").id, "latex");
    assert.equal(languageOf("Makefile").id, "plaintext");
  });
  it("holds plain, Markdown, JSON, Python and LaTeX, each id once", () => {
    const ids = LANGUAGES.map((language) => language.id);
    assert.deepEqual([...ids].sort(), ["json", "latex", "markdown", "plaintext", "python"]);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe("the LaTeX tokenizer", () => {
  it("has a root state that reads comments, commands and maths", () => {
    const rules = JSON.stringify(latex.tokenizer.root);
    assert.match(rules, /comment/);
    assert.match(rules, /keyword/);
    assert.match(rules, /string\.math|math/);
  });
  it("knows the comment character, so Toggle Comment writes %", () => {
    assert.equal(latex.conf.comments?.lineComment, "%");
  });
});
