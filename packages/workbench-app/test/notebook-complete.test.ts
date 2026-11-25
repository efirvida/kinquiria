import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { editorCompletions } from "../src/renderer/views/notebook/python.ts";

describe("the completions of a cell", () => {
  it("are the kernel's, placed where the typed text begins, with their kind and detail", () => {
    const result = editorCompletions({
      from: 5,
      completions: [
        { name: "polyfit", kind: "function", detail: "(x, y, deg)" },
        { name: "pi", kind: "statement", detail: "" },
      ],
    });
    assert.equal(result?.from, 5);
    assert.deepEqual(
      result?.items.map((o) => [o.label, o.kind, o.detail]),
      [
        ["polyfit", "function", "(x, y, deg)"],
        ["pi", "variable", undefined],
      ],
    );
  });

  it("say nothing when the kernel is busy or has nothing", () => {
    assert.equal(editorCompletions(undefined), undefined);
    assert.equal(editorCompletions({ from: 0, completions: [] }), undefined);
  });
});
