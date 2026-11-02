import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  draftOf,
  idsAllowed,
  linesOf,
  newId,
  sameCell,
  sameCells,
  textOf,
  withText,
} from "../src/renderer/views/notebook/cells.ts";
import type { NbCell, Notebook, Row } from "../src/renderer/views/notebook/types.ts";

const code = (id: string, source: string[], extra: Record<string, unknown> = {}): NbCell =>
  ({
    cell_type: "code",
    execution_count: null,
    id,
    metadata: {},
    outputs: [{ output_type: "stream", name: "stdout", text: "x" }],
    source,
    ...extra,
  }) as NbCell;

const row = (key: string, cell: NbCell): Row => ({ key, cell, ran: false });

describe("withText", () => {
  it("returns the very same cell when the text is unchanged", () => {
    const cell = code("a", ["x = 1\n", "y = 2"]);
    assert.equal(withText(cell, "x = 1\ny = 2"), cell);
  });

  it("returns a new cell that shares everything but the source when it changed", () => {
    const cell = code("a", ["x = 1"]);
    const next = withText(cell, "x = 2");
    assert.notEqual(next, cell);
    assert.equal(textOf(next), "x = 2");
    assert.equal((next as { outputs: unknown }).outputs, (cell as { outputs: unknown }).outputs);
  });
});

describe("linesOf", () => {
  it("round trips with join, keeping each line break and none on the last line", () => {
    for (const text of ["", "a", "a\n", "a\nb", "a\n\nb\n", "\n\n"]) {
      assert.equal(linesOf(text).join(""), text);
    }
    assert.deepEqual(linesOf("a\nb"), ["a\n", "b"]);
    assert.deepEqual(linesOf(""), []);
  });
});

describe("draftOf", () => {
  it("keeps every key of the notebook it does not know", () => {
    const notebook = {
      cells: [],
      metadata: { "x-meta": 1 },
      nbformat: 4,
      nbformat_minor: 5,
      "x-app": { keep: true },
    } as unknown as Notebook;
    const cell = code("a", ["1"]);
    const draft = draftOf(notebook, [row("c1", cell)]) as unknown as Record<string, unknown>;
    assert.deepEqual(draft["x-app"], { keep: true });
    assert.deepEqual(draft.metadata, { "x-meta": 1 });
    assert.deepEqual(draft.cells, [cell]);
  });

  it("keeps the unknown keys of a cell", () => {
    const cell = withText(code("a", ["1"], { "x-tag": ["t"] }), "2");
    const [out] = draftOf({ cells: [] } as unknown as Notebook, [row("c1", cell)]).cells;
    assert.deepEqual((out as unknown as Record<string, unknown>)["x-tag"], ["t"]);
  });
});

describe("idsAllowed", () => {
  it("is true from nbformat 4.5 on", () => {
    assert.equal(idsAllowed({ nbformat_minor: 5 } as Notebook), true);
    assert.equal(idsAllowed({ nbformat_minor: 4 } as Notebook), false);
    assert.equal(idsAllowed({} as Notebook), false);
  });
});

describe("newId", () => {
  it("is eight hex digits and never one already taken", () => {
    const taken = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = newId(taken);
      assert.match(id, /^[0-9a-f]{8}$/);
      assert.equal(taken.has(id), false);
      taken.add(id);
    }
  });

  it("draws again on a collision", () => {
    const real = crypto.getRandomValues.bind(crypto);
    const calls: number[] = [];
    crypto.getRandomValues = ((array: Uint8Array) => {
      calls.push(calls.length);
      array.set(calls.length === 1 ? [1, 2, 3, 4] : [5, 6, 7, 8]);
      return array;
    }) as typeof crypto.getRandomValues;
    try {
      assert.equal(newId(new Set(["01020304"])), "05060708");
      assert.equal(calls.length, 2);
    } finally {
      crypto.getRandomValues = real;
    }
  });
});

describe("sameCells", () => {
  it("is true for the cells as read, and for an edit undone", () => {
    const a = code("a", ["1"]);
    const b = code("b", ["2"]);
    assert.equal(sameCells([row("1", a), row("2", b)], [a, b]), true);
    const undone = withText(withText(a, "9"), "1");
    assert.notEqual(undone, a);
    assert.equal(sameCells([row("1", undone), row("2", b)], [a, b]), true);
  });

  it("is false for an edit, a different output, a move, an added or removed cell", () => {
    const a = code("a", ["1"]);
    const b = code("b", ["2"]);
    assert.equal(sameCells([row("1", withText(a, "x")), row("2", b)], [a, b]), false);
    assert.equal(
      sameCells([row("1", { ...a, outputs: [] } as NbCell), row("2", b)], [a, b]),
      false,
    );
    assert.equal(sameCells([row("2", b), row("1", a)], [a, b]), false);
    assert.equal(sameCells([row("1", a)], [a, b]), false);
    assert.equal(sameCells([row("1", a), row("2", b), row("3", a)], [a, b]), false);
  });

  it("does not walk the outputs", () => {
    const big = {
      output_type: "display_data",
      metadata: {},
      data: { "image/png": "A".repeat(10) },
    };
    const a = code("a", ["1"], { outputs: [big] });
    Object.defineProperty(big, "data", {
      get() {
        throw new Error("outputs were read");
      },
    });
    assert.equal(sameCell(withText(a, "2"), withText(a, "3")), false);
    assert.equal(sameCell(withText(a, "2"), withText(a, "2")), true);
  });
});
