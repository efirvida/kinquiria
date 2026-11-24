import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deleteCells,
  type Env,
  extend,
  extendToEdge,
  insertCell,
  moveActive,
  moveBlock,
  pasteCells,
  single,
} from "../src/renderer/views/notebook/cellops.ts";
import {
  blockEnd,
  headingAbove,
  headingBelow,
  headingCollapsed,
  headingKey,
  headingLevel,
  hiddenCounts,
  hiddenKeys,
  outputsHidden,
  setCollapsed,
  toggleOutputs,
  widen,
  withHeadingCollapsed,
  withOutputsHidden,
} from "../src/renderer/views/notebook/collapse.ts";
import type { DocIO } from "../src/renderer/views/notebook/document.ts";
import { OpenDoc } from "../src/renderer/views/notebook/document.ts";
import type { NbCell, Notebook, Row } from "../src/renderer/views/notebook/types.ts";

/**
 * Hidden outputs (`O`) and collapsed headings (←/→), ADR-0064 decision 1. The behaviours are those of JupyterLab 4.6.5
 * (docs/research/jupyterlab-notebook-ux-inventory.md: §3.2 `move-cursor-heading-above-or-collapse` / `…below-or-expand`,
 * B20 "selecting a h1 and ← hid every cell under it", B21 "the output bar collapses the output", §3.3 hide/show outputs).
 */

const code = (id: string, source: string, outputs = true): NbCell =>
  ({
    cell_type: "code",
    execution_count: 1,
    id,
    metadata: {},
    outputs: outputs ? [{ output_type: "stream", name: "stdout", text: ["out\n"] }] : [],
    source: [source],
  }) as unknown as NbCell;
const md = (id: string, source: string, collapsed = false): NbCell =>
  ({
    cell_type: "markdown",
    id,
    metadata: collapsed ? { heading_collapsed: true } : {},
    source: [source],
  }) as unknown as NbCell;
const row = (key: string, cell: NbCell): Row => ({ key, cell, ran: true });

/** h1 A (collapsed or not) / code a1 / h2 A.1 / code a2 / h1 B / code b1. */
const outline = (collapsedA = false, collapsedA1 = false): Row[] => [
  row("hA", md("iA", "# A", collapsedA)),
  row("a1", code("i1", "a1 = 1")),
  row("hA1", md("iA1", "## A.1", collapsedA1)),
  row("a2", code("i2", "a2 = 2")),
  row("hB", md("iB", "# B")),
  row("b1", code("i3", "b1 = 3")),
];
const keysOf = (rows: readonly Row[]) => rows.map((r) => r.key);

let counter = 0;
const env = (): Env => ({ key: () => `n${++counter}`, id: () => `new${counter}` });

describe("the metadata is JupyterLab's own (B20, B21)", () => {
  it("outputs hidden is metadata.jupyter.outputs_hidden; showing leaves no key and keeps other jupyter keys", () => {
    const cell = code("i", "x");
    const hidden = withOutputsHidden(cell, true);
    assert.deepEqual(hidden.metadata, { jupyter: { outputs_hidden: true } });
    assert.equal(outputsHidden(hidden), true);
    assert.equal(withOutputsHidden(hidden, true), hidden, "nothing to change: the same cell");
    assert.deepEqual(withOutputsHidden(hidden, false).metadata, {});
    const both = { ...cell, metadata: { jupyter: { source_hidden: true } } } as unknown as NbCell;
    const shown = withOutputsHidden(withOutputsHidden(both, true), false);
    assert.deepEqual(shown.metadata, { jupyter: { source_hidden: true } });
  });
  it("heading collapsed is metadata.heading_collapsed", () => {
    const cell = md("i", "# T");
    const collapsed = withHeadingCollapsed(cell, true);
    assert.deepEqual(collapsed.metadata, { heading_collapsed: true });
    assert.equal(headingCollapsed(collapsed), true);
    assert.equal(withHeadingCollapsed(collapsed, true), collapsed);
    assert.deepEqual(withHeadingCollapsed(collapsed, false).metadata, {});
  });
  it("a file written by JupyterLab is read: both keys, other metadata untouched", () => {
    const cell = {
      cell_type: "code",
      id: "i",
      metadata: { tags: ["x"], jupyter: { outputs_hidden: true } },
      execution_count: 2,
      outputs: [],
      source: ["1"],
    } as unknown as NbCell;
    assert.equal(outputsHidden(cell), true);
    assert.deepEqual(withOutputsHidden(cell, false).metadata, { tags: ["x"] });
  });
});

describe("headings", () => {
  it("a Markdown cell whose first line is an ATX heading has its level; nothing else does", () => {
    assert.equal(headingLevel(md("i", "# A")), 1);
    assert.equal(headingLevel(md("i", "### Deep\nbody")), 3);
    assert.equal(headingLevel(md("i", "####### seven")), undefined);
    assert.equal(headingLevel(md("i", "#nospace")), undefined);
    assert.equal(headingLevel(md("i", "text\n# later")), undefined);
    assert.equal(headingLevel(code("i", "# a comment")), undefined);
  });
  it("a collapsed heading hides the cells up to the next heading of its level or above", () => {
    const rows = outline(true);
    assert.deepEqual([...hiddenKeys(rows)], ["a1", "hA1", "a2"]);
    assert.equal(hiddenCounts(rows).get("hA"), 3);
    assert.deepEqual(
      [...hiddenKeys(outline(false, true))],
      ["a2"],
      "a deeper heading hides only its own",
    );
    assert.deepEqual([...hiddenKeys(outline())], []);
  });
  it("a collapsed heading inside a collapsed section hides nothing of its own: the outer one counts", () => {
    const rows = outline(true, true);
    assert.deepEqual([...hiddenKeys(rows)], ["a1", "hA1", "a2"]);
    assert.equal(hiddenCounts(rows).get("hA"), 3);
    assert.equal(hiddenCounts(rows).get("hA1"), undefined);
  });
  it("collapse, expand and the block of a collapsed heading", () => {
    const rows = outline();
    const done = setCollapsed(true)(rows, single("hA"), env());
    assert.ok(done);
    assert.equal(headingCollapsed(done.rows[0]?.cell as NbCell), true);
    assert.equal(done.rows[1], rows[1], "cells it hides are not touched");
    assert.equal(
      setCollapsed(true)(done.rows, single("hA"), env()),
      undefined,
      "already collapsed",
    );
    assert.equal(
      setCollapsed(true)(rows, single("a1"), env()),
      undefined,
      "only a heading collapses",
    );
    assert.equal(blockEnd(done.rows, 0), 3);
    assert.equal(blockEnd(done.rows, 4), 4);
    const back = setCollapsed(false)(done.rows, single("hA"), env());
    assert.ok(back);
    assert.equal(headingCollapsed(back.rows[0]?.cell as NbCell), false);
  });
  it("a selection of a collapsed heading is its whole section", () => {
    const rows = outline(true);
    assert.deepEqual(widen(rows, single("hA")), { active: "hA", from: "hA", to: "a2" });
    assert.deepEqual(widen(rows, single("hB")), single("hB"));
    assert.deepEqual(widen(outline(), single("hA")), single("hA"));
  });
});

describe("← and → on a heading (B20)", () => {
  it("← on an expanded heading collapses it; on a collapsed heading or a cell it goes to the heading above", () => {
    const rows = outline();
    assert.deepEqual(headingKey(rows, "hA", "left"), { collapse: true });
    assert.deepEqual(headingKey(rows, "hA1", "left"), { collapse: true });
    assert.deepEqual(headingKey(rows, "a1", "left"), { go: "hA" });
    assert.deepEqual(
      headingKey(rows, "a2", "left"),
      { go: "hA1" },
      "from a cell: the nearest heading, any level",
    );
    assert.equal(
      headingKey(outline(true), "hA", "left"),
      undefined,
      "collapsed, and no heading above",
    );
    assert.deepEqual(
      headingKey(outline(false, true), "hA1", "left"),
      { go: "hA" },
      "a collapsed heading goes to a heading of its level or above",
    );
    assert.equal(headingAbove(rows, 0), undefined);
  });
  it("→ on a collapsed heading expands it; otherwise it goes to the next heading of its level or above", () => {
    assert.deepEqual(headingKey(outline(true), "hA", "right"), { collapse: false });
    assert.deepEqual(
      headingKey(outline(), "hA", "right"),
      { go: "hB" },
      "the deeper A.1 is inside A",
    );
    assert.deepEqual(
      headingKey(outline(), "a1", "right"),
      { go: "hA1" },
      "from a cell: the next heading, any level",
    );
    assert.equal(headingKey(outline(), "b1", "right"), undefined);
    assert.equal(headingBelow(outline(), 4), undefined);
  });
});

describe("selection skips what is hidden (B20)", () => {
  it("↑ and ↓ step over the cells under a collapsed heading", () => {
    const rows = outline(true);
    assert.deepEqual(moveActive(rows, single("hA"), 1), single("hB"));
    assert.deepEqual(moveActive(rows, single("hB"), -1), single("hA"));
    assert.deepEqual(moveActive(rows, single("b1"), 1), single("b1"), "the end of the notebook");
    assert.deepEqual(
      moveActive(outline(), single("hA"), 1),
      single("a1"),
      "nothing hidden: one step",
    );
  });
  it("Shift+↓ and Shift+↑ step over them; Shift+End ends at the last shown cell", () => {
    const rows = outline(true);
    const down = extend(rows, single("hA"), 1);
    assert.deepEqual(down, { active: "hB", from: "hA", to: "hB" });
    assert.deepEqual(extend(rows, down, -1), single("hA"));
    assert.deepEqual(extendToEdge(rows, single("hB"), "bottom"), {
      active: "b1",
      from: "hB",
      to: "b1",
    });
    const hiddenTail = outline();
    hiddenTail.push(row("hC", md("iC", "# C", true)), row("c1", code("i4", "c1")));
    assert.deepEqual(extendToEdge(hiddenTail, single("hB"), "bottom").active, "hC");
  });
  it("what the selection of a collapsed heading does takes the section whole: delete, move, insert below", () => {
    const rows = outline(true);
    const whole = widen(rows, single("hA"));
    const deleted = deleteCells(rows, whole, env());
    assert.deepEqual(keysOf(deleted?.rows ?? []), ["hB", "b1"]);
    const moved = moveBlock(1)(rows, whole, env());
    assert.deepEqual(keysOf(moved?.rows ?? []), ["hB", "hA", "a1", "hA1", "a2", "b1"]);
    const up = moveBlock(-1)(rows, single("hB"), env());
    assert.deepEqual(
      keysOf(up?.rows ?? []),
      ["hB", "hA", "a1", "hA1", "a2", "b1"],
      "up past a collapsed section takes it whole",
    );
    const below = insertCell("below")(rows, single("hA"), env());
    assert.deepEqual(
      keysOf(below?.rows ?? []).slice(0, 5),
      ["hA", "a1", "hA1", "a2", below?.sel?.active ?? ""],
      "the new cell is after the section, so it is shown",
    );
    const pasted = pasteCells([code("p", "p")], "below")(rows, single("hA"), env());
    assert.equal(keysOf(pasted?.rows ?? []).indexOf(pasted?.sel?.active ?? ""), 4);
  });
});

describe("O (B21)", () => {
  it("hides the outputs of the selected code cells with outputs; when all are hidden, shows them", () => {
    const rows = [
      row("a", code("i1", "1")),
      row("b", code("i2", "2", false)),
      row("c", md("i3", "# t")),
    ];
    const first = toggleOutputs(rows, { active: "a", from: "a", to: "c" }, env());
    assert.ok(first);
    assert.equal(outputsHidden(first.rows[0]?.cell as NbCell), true);
    assert.equal(first.rows[1], rows[1], "a cell with no output is left alone");
    assert.equal(first.rows[2], rows[2]);
    const second = toggleOutputs(first.rows, { active: "a", from: "a", to: "c" }, env());
    assert.equal(outputsHidden(second?.rows[0]?.cell as NbCell), false);
    assert.deepEqual(second?.rows[0]?.cell.metadata, {}, "no key left behind");
  });
  it("a mixed selection hides them all", () => {
    const rows = [row("a", code("i1", "1")), row("b", code("i2", "2"))];
    const one = toggleOutputs(rows, single("a"), env());
    assert.ok(one);
    const mixed = toggleOutputs(one.rows, { active: "a", from: "a", to: "b" }, env());
    assert.equal(outputsHidden(mixed?.rows[1]?.cell as NbCell), true);
    assert.equal(outputsHidden(mixed?.rows[0]?.cell as NbCell), true);
  });
  it("a selection without a cell that has outputs does nothing", () => {
    const rows = [row("a", code("i1", "1", false)), row("c", md("i3", "# t"))];
    assert.equal(toggleOutputs(rows, { active: "a", from: "a", to: "c" }, env()), undefined);
  });
});

/** A document with the outline, to prove the operations through what the view holds: unsaved, saved, undone. */
function doc(cells: NbCell[]) {
  const notebook = { cells, metadata: {}, nbformat: 4, nbformat_minor: 5 } as unknown as Notebook;
  let saved: Notebook | undefined;
  const io: DocIO = {
    read: async () => ({ revision: "r1", notebook, kernel: { available: false } as never }),
    save: async (_path, written) => {
      saved = written;
      return { revision: "r2" };
    },
  };
  return { open: new OpenDoc("analysis/a.ipynb", io, () => undefined), saved: () => saved };
}

describe("through the document", () => {
  const cells = () => [
    md("iA", "# A"),
    code("i1", "a1 = 1"),
    md("iB", "# B"),
    code("i2", "b1 = 2"),
  ];
  it("collapsing marks the notebook unsaved, is saved under JupyterLab's key, and Z undoes it (unsaved again no more)", async () => {
    const { open, saved } = doc(cells());
    await open.load();
    const [head] = open.state.rows;
    assert.ok(head);
    open.perform(setCollapsed(true), single(head.key));
    assert.equal(open.state.dirty, true);
    assert.deepEqual(hiddenCounts(open.state.rows).get(head.key), 1);
    assert.equal(await open.save(), true);
    const first = saved()?.cells[0] as unknown as { metadata: unknown };
    assert.deepEqual(first?.metadata, { heading_collapsed: true });
    open.undo();
    assert.equal(
      headingCollapsed(open.state.rows[0]?.cell as NbCell),
      false,
      "undo restores the section",
    );
    assert.equal(hiddenKeys(open.state.rows).size, 0);
    open.redo();
    assert.equal(hiddenKeys(open.state.rows).size, 1);
  });
  it("hiding outputs is saved as outputs_hidden and undone with Z; the outputs themselves are kept", async () => {
    const { open, saved } = doc(cells());
    await open.load();
    const second = open.state.rows[1];
    assert.ok(second);
    open.perform(toggleOutputs, single(second.key));
    assert.equal(await open.save(), true);
    const written = saved()?.cells[1] as unknown as { metadata: unknown; outputs: unknown[] };
    assert.deepEqual(written.metadata, { jupyter: { outputs_hidden: true } });
    assert.equal(
      written.outputs.length,
      1,
      "nbformat keeps the outputs; only the flag says they are hidden",
    );
    open.undo();
    assert.equal(outputsHidden(open.state.rows[1]?.cell as NbCell), false);
  });
  it("a run shows its outputs again; the first output of a new run clears the hidden mark", async () => {
    const { open } = doc(cells());
    await open.load();
    const second = open.state.rows[1];
    assert.ok(second);
    open.perform(toggleOutputs, single(second.key));
    open.appendOutput(
      { key: second.key } as never,
      { output_type: "stream", name: "stdout", text: ["new\n"] } as never,
      true,
    );
    assert.equal(outputsHidden(open.state.rows[1]?.cell as NbCell), false);
  });
});
