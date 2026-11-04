import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { highlightPython, linesOf } from "../src/renderer/views/notebook/highlight.ts";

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

describe("the lines of a read cell", () => {
  it("are the pieces cut at each line break, with a line for an empty cell", () => {
    const lines = linesOf(highlightPython('import os\n\nx = "a"'));
    assert.equal(lines.length, 3);
    assert.deepEqual(
      lines.map((line) => line.map((piece) => piece.text).join("")),
      ["import os", "", 'x = "a"'],
    );
    assert.equal(lines[0]?.[0]?.cls, "k");
    assert.deepEqual(linesOf(highlightPython("")), [[]]);
  });

  it("keep a trailing line break as an empty last line, like an editor", () => {
    assert.equal(linesOf(highlightPython("a = 1\n")).length, 2);
  });
});

describe("the HTML of a table output", () => {
  it("loses its styles before it is read, and keeps everything else", async () => {
    const { withoutStyles } = await import("../src/renderer/views/notebook/table.ts");
    const html =
      '<style>.x{color:red}</style><table style="a:b"><tr style=\'text-align: right;\'><th class="c">k</th></tr></table>';
    assert.equal(withoutStyles(html), '<table><tr><th class="c">k</th></tr></table>');
  });
});
