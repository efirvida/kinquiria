import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { highlightCode, linesOf } from "../src/renderer/views/notebook/highlight.ts";

const text = (parts: ReturnType<typeof highlightCode>) => parts.map((part) => part.text).join("");

describe("the Python a cell shows when it is read, not edited", () => {
  it("gives back exactly the source, line breaks and blank lines included", () => {
    const source = 'import numpy as np\n\n# a note\nx = "a"  \n';
    assert.equal(text(highlightCode(source)), source);
  });

  it("names keywords, strings, numbers and comments with the mockup's classes", () => {
    const parts = highlightCode('for i in range(3):\n    print("a")  # done');
    const classOf = (word: string) => parts.find((part) => part.text === word)?.cls;
    assert.equal(classOf("for"), "k");
    assert.equal(classOf("in"), "k");
    assert.equal(classOf("3"), "n");
    assert.equal(classOf('"a"'), "s");
    assert.equal(classOf("# done"), "c");
    assert.equal(classOf("print"), "b");
  });

  it("leaves plain names without a class", () => {
    const parts = highlightCode("coupons = 1");
    assert.equal(parts.find((part) => part.text === "coupons")?.cls, undefined);
  });

  it("is empty for an empty cell", () => {
    assert.deepEqual(highlightCode(""), []);
  });
});

describe("the lines of a read cell", () => {
  it("are the pieces cut at each line break, with a line for an empty cell", () => {
    const lines = linesOf(highlightCode('import os\n\nx = "a"'));
    assert.equal(lines.length, 3);
    assert.deepEqual(
      lines.map((line) => line.map((piece) => piece.text).join("")),
      ["import os", "", 'x = "a"'],
    );
    assert.equal(lines[0]?.[0]?.cls, "k");
    assert.deepEqual(linesOf(highlightCode("")), [[]]);
  });

  it("keep a trailing line break as an empty last line, like an editor", () => {
    assert.equal(linesOf(highlightCode("a = 1\n")).length, 2);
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

describe("the other languages of kernels", () => {
  const of = (source: string, language: string) => {
    const parts = highlightCode(source, language);
    assert.equal(text(parts), source);
    return parts.filter((part) => part.cls !== undefined).map((part) => `${part.cls}:${part.text}`);
  };
  it("R: its names may hold dots, and a string goes on over the lines", () => {
    assert.deepEqual(
      of("fit <- lm(y ~ x, data.frame(a = 'b\nc')) # ok\nif (TRUE) stats::sd(1L)", "r"),
      ["b:lm", "b:data.frame", "s:'b\nc'", "c:# ok", "k:if", "k:TRUE", "f:sd", "n:1L"],
    );
  });
  it("Julia: a definition, a block comment, and a quote that is not a string", () => {
    assert.deepEqual(of("function f(A)\n  A' * '#' #= a\nb =# \nend", "julia"), [
      "k:function",
      "f:f",
      "s:'#'",
      "c:#= a\nb =#",
      "k:end",
    ]);
  });
  it("one it does not know is drawn plain", () => {
    assert.deepEqual(highlightCode("puts 1", "ruby"), [{ text: "puts 1" }]);
  });
});
