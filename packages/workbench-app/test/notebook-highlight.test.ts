import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { highlightPython } from "../src/renderer/views/notebook/highlight.ts";

const text = (parts: ReturnType<typeof highlightPython>) => parts.map((part) => part.text).join("");

describe("the Python a cell shows when it is read, not edited", () => {
  it("gives back exactly the source, line breaks and blank lines included", () => {
    const source = 'import numpy as np\n\n# a note\nx = "a"  \n';
    assert.equal(text(highlightPython(source)), source);
  });

  it("names keywords, strings, numbers and comments with the mockup's classes", () => {
    const parts = highlightPython('for i in range(3):\n    print("a")  # done');
    const classOf = (word: string) => parts.find((part) => part.text === word)?.cls;
    assert.equal(classOf("for"), "k");
    assert.equal(classOf("in"), "k");
    assert.equal(classOf("3"), "n");
    assert.equal(classOf('"a"'), "s");
    assert.equal(classOf("# done"), "c");
    assert.equal(classOf("print"), "b");
  });

  it("leaves plain names without a class", () => {
    const parts = highlightPython("coupons = 1");
    assert.equal(parts.find((part) => part.text === "coupons")?.cls, undefined);
  });

  it("is empty for an empty cell", () => {
    assert.deepEqual(highlightPython(""), []);
  });
});
