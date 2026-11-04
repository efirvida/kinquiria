import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { kernelSource } from "../src/renderer/views/notebook/python.ts";

/** The part of a completion context the source reads. */
const context = (doc: string, pos: number, explicit = false) =>
  ({
    explicit,
    aborted: false,
    pos,
    state: { doc: { toString: () => doc } },
    matchBefore: (pattern: RegExp) => {
      const before = doc.slice(0, pos);
      const found = before.match(new RegExp(`(?:${pattern.source})$`));
      return found === null ? null : { from: pos - found[0].length, to: pos, text: found[0] };
    },
  }) as never;

describe("the completions of a cell", () => {
  it("are the kernel's, placed where the typed text begins, with their kind and detail", async () => {
    const source = kernelSource(async () => ({
      from: 5,
      completions: [
        { name: "polyfit", kind: "function", detail: "(x, y, deg)" },
        { name: "pi", kind: "statement", detail: "" },
      ],
    }));
    const result = await source(context("np.po", 5));
    assert.equal(result?.from, 5);
    assert.deepEqual(
      result?.options.map((o) => [o.label, o.type, o.detail]),
      [
        ["polyfit", "function", "(x, y, deg)"],
        ["pi", "variable", undefined],
      ],
    );
  });

  it("do not ask while nothing is typed, unless the person asks", async () => {
    let asked = 0;
    const source = kernelSource(async () => {
      asked++;
      return { from: 0, completions: [{ name: "print", kind: "function", detail: "" }] };
    });
    assert.equal(await source(context("x = ", 4)), null);
    assert.equal(asked, 0);
    assert.notEqual(await source(context("x = ", 4, true)), null);
    assert.equal(asked, 1);
  });

  it("say nothing when the kernel is busy or has nothing", async () => {
    assert.equal(await kernelSource(async () => undefined)(context("pri", 3)), null);
    assert.equal(
      await kernelSource(async () => ({ from: 0, completions: [] }))(context("pri", 3)),
      null,
    );
  });
});
