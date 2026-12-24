import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { latexOf } from "../src/renderer/viewers/manuscript/objects.ts";
import { typedCommand } from "../src/renderer/viewers/manuscript/typedCommand.ts";

describe("the LaTeX a label names", () => {
  const text =
    "\\begin{document}\n\\section{One}\\label{sec:one}\n\\begin{equation}\\label{eq:a}\n  a\n\\end{equation}\n\\begin{figure}\n\\begin{center}x\\end{center}\n\\label{fig:b}\n\\end{figure}\n\\end{document}";
  it("is the environment around it", () => {
    assert.equal(latexOf(text, "eq:a"), "\\begin{equation}\\label{eq:a}\n  a\n\\end{equation}");
    assert.equal(
      latexOf(text, "fig:b"),
      "\\begin{figure}\n\\begin{center}x\\end{center}\n\\label{fig:b}\n\\end{figure}",
    );
  });
  it("is its line when it names a section", () => {
    assert.equal(latexOf(text, "sec:one"), "\\section{One}\\label{sec:one}");
    assert.equal(latexOf("a\n\\section{T}\\label{s}", "s"), "\\section{T}\\label{s}");
  });
  it("is nothing for a label that is gone", () => assert.equal(latexOf(text, "eq:z"), undefined));
});

describe("a command that is being typed", () => {
  it("is what follows its backslash", () => {
    assert.equal(typedCommand("as shown \\", ""), "");
    assert.equal(typedCommand("\\ci", "."), "ci");
    assert.equal(typedCommand("50\\% of \\kq", ""), "kq");
  });
  it("is not a line break, a comment, or a command already written", () => {
    assert.equal(typedCommand("a & b \\\\", ""), undefined);
    assert.equal(typedCommand("% \\", ""), undefined);
    assert.equal(typedCommand("\\ci", "te{a}"), undefined);
    assert.equal(typedCommand("\\cite", "{a}"), undefined);
    assert.equal(typedCommand("plain", ""), undefined);
  });
});
