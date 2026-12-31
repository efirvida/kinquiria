import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { textOf } from "../src/renderer/outputs/cells.ts";
import type { NbCell, Notebook, Row } from "../src/renderer/outputs/types.ts";
import {
  changeType,
  copyOf,
  deleteCells,
  type Env,
  extend,
  extendTo,
  extendToEdge,
  heading,
  insertCell,
  mergeAbove,
  mergeBelow,
  mergeSelected,
  moveActive,
  moveBlock,
  pasteCells,
  selectAll,
  selectedKeys,
  single,
  splitAt,
  valid,
} from "../src/renderer/views/notebook/cellops.ts";
import { clipboard } from "../src/renderer/views/notebook/clipboard.ts";
import type { DocIO } from "../src/renderer/views/notebook/document.ts";
import { OpenDoc } from "../src/renderer/views/notebook/document.ts";
import { History, reapply } from "../src/renderer/views/notebook/history.ts";
import { commandFor, type Stroke } from "../src/renderer/views/notebook/keys.ts";

const code = (id: string, source: string, extra: Record<string, unknown> = {}): NbCell =>
  ({
    cell_type: "code",
    execution_count: 3,
    id,
    metadata: { kinquiria: { run: { wallSeconds: 1, cpuSeconds: 1, peakRssKb: 10 } } },
    outputs: [{ output_type: "stream", name: "stdout", text: ["out\n"] }],
    source: [source],
    ...extra,
  }) as unknown as NbCell;
const markdown = (id: string, source: string): NbCell =>
  ({ cell_type: "markdown", id, metadata: {}, source: [source] }) as unknown as NbCell;
const row = (key: string, cell: NbCell): Row => ({ key, cell, ran: true });

const abc = (): Row[] => [
  row("a", code("ia", "a = 1")),
  row("b", markdown("ib", "# b")),
  row("c", code("ic", "c = 3")),
  row("d", code("id", "d = 4")),
];
/** A row's cell, typed as the test reads it; an empty object when there is no such row. */
const cellAt = <T = Record<string, unknown>>(found: Row | undefined): T =>
  (found?.cell ?? {}) as unknown as T;
const keysOf = (rows: readonly Row[]) => rows.map((r) => r.key);

let counter = 0;
const env = (ids = true): Env => ({
  key: () => `n${++counter}`,
  id: () => (ids ? `new${counter}` : undefined),
});

const stroke = (key: string, extra: Partial<Stroke> = {}): Stroke => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
});

describe("command keys (JupyterLab 4 defaults)", () => {
  const cmd = (s: Stroke) => commandFor(s, undefined, 0).command;
  it("single keys of command mode", () => {
    assert.equal(cmd(stroke("ArrowUp")), "up");
    assert.equal(cmd(stroke("k")), "up");
    assert.equal(cmd(stroke("ArrowDown")), "down");
    assert.equal(cmd(stroke("j")), "down");
    assert.equal(cmd(stroke("a")), "insertAbove");
    assert.equal(cmd(stroke("b")), "insertBelow");
    assert.equal(cmd(stroke("x")), "cut");
    assert.equal(cmd(stroke("c")), "copy");
    assert.equal(cmd(stroke("v")), "pasteBelow");
    assert.equal(cmd(stroke("V", { shiftKey: true })), "pasteAbove");
    assert.equal(cmd(stroke("z")), "undo");
    assert.equal(cmd(stroke("Z", { shiftKey: true })), "redo");
    assert.equal(cmd(stroke("m")), "toMarkdown");
    assert.equal(cmd(stroke("y")), "toCode");
    assert.equal(cmd(stroke("r")), "toRaw");
    assert.equal(cmd(stroke("3")), "heading3");
    assert.equal(cmd(stroke("M", { shiftKey: true })), "merge");
    assert.equal(cmd(stroke("L", { shiftKey: true })), "lineNumbers");
    assert.equal(cmd(stroke("A", { shiftKey: true })), "headingAbove");
    assert.equal(cmd(stroke("B", { shiftKey: true })), "headingBelow");
  });
  it("Shift extends, Home and End go to the edges", () => {
    assert.equal(cmd(stroke("ArrowUp", { shiftKey: true })), "extendUp");
    assert.equal(cmd(stroke("K", { shiftKey: true })), "extendUp");
    assert.equal(cmd(stroke("ArrowDown", { shiftKey: true })), "extendDown");
    assert.equal(cmd(stroke("J", { shiftKey: true })), "extendDown");
    assert.equal(cmd(stroke("Home", { shiftKey: true })), "extendTop");
    assert.equal(cmd(stroke("End", { shiftKey: true })), "extendBottom");
  });
  it("the keys with Ctrl or ⌘", () => {
    assert.equal(cmd(stroke("a", { ctrlKey: true })), "selectAll");
    assert.equal(cmd(stroke("a", { metaKey: true })), "selectAll");
    assert.equal(cmd(stroke("Backspace", { ctrlKey: true })), "mergeAbove");
    assert.equal(cmd(stroke("M", { ctrlKey: true, shiftKey: true })), "mergeBelow");
    assert.equal(cmd(stroke("ArrowUp", { ctrlKey: true, shiftKey: true })), "moveUp");
    assert.equal(cmd(stroke("ArrowDown", { metaKey: true, shiftKey: true })), "moveDown");
  });
  it("the page keeps Ctrl/⌘/Alt keys it owns (copy, paste, reload, find)", () => {
    for (const key of ["c", "v", "x", "z", "r", "f", "s"]) {
      const mapped = commandFor(stroke(key, { ctrlKey: true }), undefined, 0);
      assert.equal(mapped.taken, false, `Ctrl+${key}`);
      assert.equal(commandFor(stroke(key, { metaKey: true }), undefined, 0).taken, false);
      assert.equal(commandFor(stroke(key, { altKey: true }), undefined, 0).taken, false);
    }
    assert.equal(commandFor(stroke("q"), undefined, 0).taken, false);
    assert.equal(commandFor(stroke("Enter"), undefined, 0).taken, false);
  });
  it("D D deletes and I I interrupts, within a second; one press only waits", () => {
    const first = commandFor(stroke("d"), undefined, 1000);
    assert.equal(first.command, undefined);
    assert.deepEqual(first.pending, { key: "d", at: 1000 });
    assert.equal(commandFor(stroke("d"), first.pending, 1500).command, "delete");
    assert.equal(commandFor(stroke("d"), first.pending, 2500).command, undefined, "too late");
    assert.equal(commandFor(stroke("i"), first.pending, 1200).command, undefined, "another key");
    const i = commandFor(stroke("i"), undefined, 0);
    assert.equal(commandFor(stroke("i"), i.pending, 100).command, "interrupt");
  });
  it("0 0 restarts the kernel (inventory §3.4, B14), within a second; one 0 only waits; Shift+0 and Ctrl+0 are the page's", () => {
    const first = commandFor(stroke("0"), undefined, 1000);
    assert.equal(first.command, undefined);
    assert.equal(first.taken, true);
    assert.deepEqual(first.pending, { key: "0", at: 1000 });
    assert.equal(commandFor(stroke("0"), first.pending, 1600).command, "restart");
    assert.equal(commandFor(stroke("0"), first.pending, 2600).command, undefined, "too late");
    assert.equal(commandFor(stroke("d"), first.pending, 1200).command, undefined, "another key");
    assert.equal(commandFor(stroke("0", { ctrlKey: true }), undefined, 0).taken, false);
    assert.equal(commandFor(stroke("0", { shiftKey: true }), undefined, 0).taken, false);
  });
  it("O toggles the outputs; ← and → are the heading keys (inventory §3.2 B20, §3.3)", () => {
    assert.equal(cmd(stroke("o")), "toggleOutputs");
    assert.equal(cmd(stroke("ArrowLeft")), "headingLeft");
    assert.equal(cmd(stroke("ArrowRight")), "headingRight");
  });
  it("Shift+O scrolls long outputs; Shift+R is the side-by-side render (notebook-leftovers.test.ts)", () => {
    assert.equal(
      commandFor(stroke("O", { shiftKey: true }), undefined, 0).command,
      "scrollOutputs",
    );
    assert.equal(commandFor(stroke("R", { shiftKey: true }), undefined, 0).command, "sideBySide");
  });
});

describe("selection", () => {
  it("↑ and ↓ move the active cell and leave one selected cell; they stop at the ends", () => {
    const rows = abc();
    const down = moveActive(rows, single("a"), 1);
    assert.deepEqual(down, single("b"));
    assert.deepEqual(moveActive(rows, single("a"), -1), single("a"));
    assert.deepEqual(moveActive(rows, single("d"), 1), single("d"));
    const wide = extend(rows, single("a"), 1);
    assert.deepEqual(moveActive(rows, wide, 1), single("c"), "a range collapses to the neighbour");
  });
  it("Shift+↓ twice selects three cells, Shift+↑ shrinks (inventory B3)", () => {
    const rows = abc();
    let sel = extend(rows, single("a"), 1);
    sel = extend(rows, sel, 1);
    assert.deepEqual(selectedKeys(rows, sel), ["a", "b", "c"]);
    assert.equal(sel.active, "c");
    sel = extend(rows, sel, -1);
    assert.deepEqual(selectedKeys(rows, sel), ["a", "b"]);
  });
  it("Shift+↑ from the middle grows upwards from the anchor", () => {
    const rows = abc();
    const sel = extend(rows, single("c"), -1);
    assert.deepEqual(selectedKeys(rows, sel), ["b", "c"]);
    assert.equal(sel.active, "b");
  });
  it("Shift+End and Shift+Home select to the edges from the anchor", () => {
    const rows = abc();
    const down = extendToEdge(rows, single("b"), "bottom");
    assert.deepEqual(selectedKeys(rows, down), ["b", "c", "d"]);
    const up = extendToEdge(rows, single("c"), "top");
    assert.deepEqual(selectedKeys(rows, up), ["a", "b", "c"]);
  });
  it("Shift+click selects the range from the active cell and the active cell stays", () => {
    const rows = abc();
    const sel = extendTo(rows, single("b"), "d");
    assert.deepEqual(selectedKeys(rows, sel), ["b", "c", "d"]);
    assert.equal(sel.active, "b");
    assert.deepEqual(selectedKeys(rows, extendTo(rows, single("c"), "a")), ["a", "b", "c"]);
  });
  it("Ctrl/⌘+A selects every cell and the active cell stays", () => {
    const rows = abc();
    const sel = selectAll(rows, single("c"));
    assert.deepEqual(selectedKeys(rows, sel), keysOf(rows));
    assert.equal(sel.active, "c");
  });
  it("a selection whose cells are gone is replaced by the first cell, or nothing", () => {
    const rows = abc();
    assert.deepEqual(valid(rows, single("zzz")), single("a"));
    assert.equal(valid([], single("a")), undefined);
    const sel = single("b");
    assert.equal(valid(rows, sel), sel);
  });
});

describe("insert, delete, cut, copy, paste", () => {
  it("A inserts a code cell above and B below the active one; the new cell is the selection", () => {
    const rows = abc();
    const above = insertCell("above")(rows, single("b"), env());
    assert.deepEqual(keysOf(above?.rows ?? []).slice(0, 1), ["a"]);
    assert.equal(above?.rows[1]?.cell.cell_type, "code");
    assert.equal(above?.sel?.active, above?.rows[1]?.key);
    assert.equal(above?.rows[2]?.key, "b");
    const below = insertCell("below")(rows, single("b"), env());
    assert.equal(below?.rows[2]?.cell.cell_type, "code");
    assert.equal(below?.rows[3]?.key, "c");
    assert.equal(below?.edit, undefined, "command mode stays");
    assert.equal(textOf(cellAt<NbCell>(below?.rows[2])), "");
  });
  it("a new cell has an id only when the file has ids", () => {
    const withId = insertCell("below")(abc(), single("a"), env(true));
    assert.ok(withId?.rows[1]?.cell.id);
    const without = insertCell("below")(abc(), single("a"), env(false));
    assert.equal(without?.rows[1]?.cell.id, undefined);
  });
  it("Shift+A / Shift+B insert a heading cell and edit it", () => {
    const done = insertCell("below", "markdown", "# ")(abc(), single("a"), env());
    assert.equal(done?.rows[1]?.cell.cell_type, "markdown");
    assert.equal(textOf(cellAt<NbCell>(done?.rows[1])), "# ");
    assert.equal(done?.edit, true);
  });
  it("D D deletes the selected cells; the cell in their place is selected, else the one before", () => {
    const rows = abc();
    const middle = deleteCells(rows, extend(rows, single("b"), 1), env());
    assert.deepEqual(keysOf(middle?.rows ?? []), ["a", "d"]);
    assert.deepEqual(middle?.sel, single("d"));
    const last = deleteCells(rows, single("d"), env());
    assert.deepEqual(last?.sel, single("c"));
    const all = deleteCells([row("a", markdown("x", "t"))], single("a"), env());
    assert.equal(all?.rows.length, 1, "an empty cell to write in is left, as in Jupyter");
    assert.equal(all?.rows[0]?.cell.cell_type, "code");
    assert.equal(textOf(cellAt<NbCell>(all?.rows[0])), "");
    assert.deepEqual(all?.sel, single(all?.rows[0]?.key ?? ""));
  });
  it("copy then paste puts new cells (new key, new id, same content) below; paste above too", () => {
    const rows = abc();
    const cells = copyOf(rows, extend(rows, single("a"), 1));
    assert.equal(cells.length, 2);
    const below = pasteCells(cells, "below")(rows, single("c"), env());
    assert.deepEqual(keysOf(below?.rows ?? []).slice(0, 3), ["a", "b", "c"]);
    const pasted = below?.rows.slice(3, 5) ?? [];
    assert.equal(pasted.length, 2);
    assert.notEqual(pasted[0]?.cell.id, "ia");
    assert.equal(textOf(cellAt<NbCell>(pasted[0])), "a = 1");
    assert.deepEqual(
      cellAt<{ outputs?: unknown }>(pasted[0]).outputs,
      cellAt<{ outputs?: unknown }>(rows[0]).outputs,
    );
    assert.equal(below?.sel?.active, pasted[1]?.key);
    assert.equal(below?.sel?.from, pasted[0]?.key);
    const above = pasteCells(cells, "above")(rows, single("c"), env());
    assert.equal(above?.rows[2]?.cell.cell_type, "code");
    assert.equal(above?.rows[4]?.key, "c");
  });
  it("pasting drops the id into a file without ids; nothing held pastes nothing", () => {
    const cells = copyOf(abc(), single("a"));
    const done = pasteCells(cells, "below")(abc(), single("a"), env(false));
    assert.equal(done?.rows[1]?.cell.id, undefined);
    assert.equal(pasteCells([], "below")(abc(), single("a"), env()), undefined);
  });
  it("the clipboard is shared: one holder for every notebook", () => {
    clipboard.hold(copyOf(abc(), single("c")));
    assert.equal(textOf(clipboard.cells[0] as NbCell), "c = 3");
    const other = [row("z", code("iz", "z = 0"))];
    const done = pasteCells(clipboard.cells, "below")(other, single("z"), env());
    assert.equal(done?.rows.length, 2);
    assert.equal(textOf(cellAt<NbCell>(done?.rows[1])), "c = 3");
  });
});

describe("cell types", () => {
  it("M makes a markdown cell without outputs, count or run record; Y brings a blank code cell back", () => {
    const rows = abc();
    const done = changeType("markdown")(rows, single("a"), env());
    const cell = done?.rows[0]?.cell as unknown as Record<string, unknown>;
    assert.equal(cell.cell_type, "markdown");
    assert.equal(cell.outputs, undefined);
    assert.equal(cell.execution_count, undefined);
    assert.deepEqual((cell.metadata as Record<string, unknown>).kinquiria, {});
    assert.equal(textOf(cellAt<NbCell>(done?.rows[0])), "a = 1");
    assert.equal(done?.rows[0]?.key, "a");
    const back = changeType("code")(done?.rows ?? [], single("a"), env());
    const code = back?.rows[0]?.cell as unknown as Record<string, unknown>;
    assert.equal(code.cell_type, "code");
    assert.equal(code.execution_count, null);
    assert.deepEqual(code.outputs, []);
  });
  it("R makes raw cells of the whole selection; a cell already of the type is untouched", () => {
    const rows = abc();
    const done = changeType("raw")(rows, extend(rows, single("a"), 1), env());
    assert.equal(done?.rows[0]?.cell.cell_type, "raw");
    assert.equal(done?.rows[1]?.cell.cell_type, "raw");
    assert.equal(done?.rows[2], rows[2]);
    assert.equal(changeType("code")(rows, single("a"), env()), undefined);
  });
  it("an agent's cell stays the agent's when its type changes", () => {
    const agent = row("g", code("ig", "x", { metadata: { kinquiria: { origin: "agent" } } }));
    const done = changeType("markdown")([agent], single("g"), env());
    assert.deepEqual(
      cellAt<{ metadata: Record<string, unknown> }>(done?.rows[0]).metadata.kinquiria,
      {
        origin: "agent",
      },
    );
  });
  it("1–6 make each selected cell a heading of that level, a code cell too", () => {
    const rows = abc();
    const sel = selectAll(rows, single("a"));
    const done = heading(2)(rows, sel, env());
    assert.equal(textOf(cellAt<NbCell>(done?.rows[1])), "## b");
    assert.equal(done?.rows[0]?.cell.cell_type, "markdown");
    assert.equal(textOf(cellAt<NbCell>(done?.rows[0])), "## a = 1");
    const again = heading(3)(done?.rows ?? [], sel, env());
    assert.equal(textOf(cellAt<NbCell>(again?.rows[1])), "### b");
    const plain = [row("p", markdown("ip", "text"))];
    assert.equal(textOf(heading(1)(plain, single("p"), env())?.rows[0]?.cell as NbCell), "# text");
    const same = [row("p", markdown("ip", "# text"))];
    assert.equal(heading(1)(same, single("p"), env()), undefined);
  });
});

describe("merge and split", () => {
  it("Shift+M merges the selected cells with a blank line between, as the first cell, without its old run", () => {
    const rows = abc();
    const done = mergeSelected(rows, extend(rows, single("c"), 1), env());
    assert.deepEqual(keysOf(done?.rows ?? []), ["a", "b", "c"]);
    const merged = done?.rows[2]?.cell as unknown as Record<string, unknown>;
    assert.equal(textOf(merged as unknown as NbCell), "c = 3\n\nd = 4");
    assert.equal(merged.id, "ic");
    assert.deepEqual(merged.outputs, []);
    assert.equal(merged.execution_count, null);
    assert.deepEqual((merged.metadata as Record<string, unknown>).kinquiria, {});
    assert.deepEqual(done?.sel, single("c"));
  });
  it("Shift+M on one cell merges it with the cell below; at the last cell there is nothing", () => {
    const rows = abc();
    assert.deepEqual(keysOf(mergeSelected(rows, single("a"), env())?.rows ?? []), ["a", "c", "d"]);
    assert.equal(mergeSelected(rows, single("d"), env()), undefined);
  });
  it("the first cell's type wins: code absorbs Markdown, Markdown absorbs code", () => {
    const rows = abc();
    const codeFirst = mergeSelected(rows, extend(rows, single("a"), 1), env());
    assert.equal(codeFirst?.rows[0]?.cell.cell_type, "code");
    const mdFirst = mergeSelected(rows, extend(rows, single("b"), 1), env());
    assert.equal(mdFirst?.rows[1]?.cell.cell_type, "markdown");
    assert.equal(textOf(cellAt<NbCell>(mdFirst?.rows[1])), "# b\n\nc = 3");
  });
  it("Ctrl+Backspace merges with the cell above; Ctrl+Shift+M with the one below", () => {
    const rows = abc();
    assert.deepEqual(keysOf(mergeAbove(rows, single("c"), env())?.rows ?? []), ["a", "b", "d"]);
    assert.equal(mergeAbove(rows, single("a"), env()), undefined);
    assert.deepEqual(keysOf(mergeBelow(rows, single("c"), env())?.rows ?? []), ["a", "b", "c"]);
    assert.equal(mergeBelow(rows, single("d"), env()), undefined);
  });
  it("merging an agent's cell into the person's keeps the agent's mark, so it still waits for the person's say (ADR-0052)", () => {
    const rows = [
      row("p", code("ip", "p = 1", { metadata: {} })),
      row("g", code("ig", "g = 2", { metadata: { kinquiria: { origin: "agent" } } })),
    ];
    const done = mergeSelected(rows, single("p"), env());
    assert.deepEqual(
      cellAt<{ metadata: Record<string, unknown> }>(done?.rows[0]).metadata.kinquiria,
      {
        origin: "agent",
      },
    );
  });
  it("Ctrl+Shift+- splits at the cursor: the head keeps its id and outputs, the rest is a new cell, edited", () => {
    const rows = [row("a", code("ia", "x = 1\ny = 2"))];
    const done = splitAt(5)(rows, single("a"), env());
    assert.equal(done?.rows.length, 2);
    assert.equal(textOf(cellAt<NbCell>(done?.rows[0])), "x = 1");
    assert.equal(done?.rows[0]?.cell.id, "ia");
    assert.ok(cellAt<{ outputs: unknown[] }>(done?.rows[0]).outputs.length > 0);
    const rest = done?.rows[1]?.cell as unknown as Record<string, unknown>;
    assert.equal(textOf(rest as unknown as NbCell), "y = 2");
    assert.notEqual(rest.id, "ia");
    assert.deepEqual(rest.outputs, []);
    assert.equal(rest.execution_count, null);
    assert.deepEqual(done?.sel, single(done?.rows[1]?.key as string));
    assert.equal(done?.edit, true);
  });
  it("a Markdown cell splits too, and an offset past the end is clamped", () => {
    const done = splitAt(99)([row("m", markdown("im", "text"))], single("m"), env());
    assert.equal(done?.rows[1]?.cell.cell_type, "markdown");
    assert.equal(textOf(cellAt<NbCell>(done?.rows[1])), "");
  });
});

describe("moving", () => {
  it("Ctrl+Shift+↓ moves the selected block down one place; the selection stays", () => {
    const rows = abc();
    const sel = extend(rows, single("a"), 1);
    const done = moveBlock(1)(rows, sel, env());
    assert.deepEqual(keysOf(done?.rows ?? []), ["c", "a", "b", "d"]);
    assert.deepEqual(done?.sel, sel);
  });
  it("Ctrl+Shift+↑ moves it up; at the ends it does nothing", () => {
    const rows = abc();
    assert.deepEqual(keysOf(moveBlock(-1)(rows, single("c"), env())?.rows ?? []), [
      "a",
      "c",
      "b",
      "d",
    ]);
    assert.equal(moveBlock(-1)(rows, single("a"), env()), undefined);
    assert.equal(moveBlock(1)(rows, single("d"), env()), undefined);
    assert.equal(moveBlock(1)(rows, selectAll(rows, single("a")), env()), undefined);
  });
});

describe("history of cell operations", () => {
  it("undo of a delete brings the very same row back: id, outputs and run record", () => {
    const rows = abc();
    const history = new History();
    const done = deleteCells(rows, single("c"), env());
    assert.ok(done);
    history.record({ before: rows, after: done.rows, selBefore: single("c"), selAfter: done.sel });
    const back = history.undo(done.rows);
    assert.deepEqual(keysOf(back?.rows ?? []), ["a", "b", "c", "d"]);
    assert.equal(back?.rows[2], rows[2], "the same object, so nothing is unsaved");
    assert.deepEqual(back?.sel, single("c"));
    const again = history.redo(back?.rows ?? []);
    assert.deepEqual(keysOf(again?.rows ?? []), ["a", "b", "d"]);
    assert.equal(history.redo(again?.rows ?? []), undefined);
  });
  it("undo keeps what happened to the cells the operation did not touch (a later run's outputs)", () => {
    const rows = abc();
    const done = deleteCells(rows, single("c"), env());
    assert.ok(done);
    const history = new History();
    history.record({ before: rows, after: done.rows, selBefore: single("c"), selAfter: done.sel });
    const ran = done.rows.map((r) =>
      r.key === "a" ? { ...r, cell: { ...r.cell, execution_count: 9 } as NbCell } : r,
    );
    const back = history.undo(ran);
    assert.equal(cellAt<{ execution_count: number }>(back?.rows[0]).execution_count, 9);
    assert.equal(back?.rows[2], rows[2]);
  });
  it("a new operation ends the redo; undo with nothing to undo answers nothing", () => {
    const history = new History();
    assert.equal(history.undo([]), undefined);
    const rows = abc();
    const one = deleteCells(rows, single("a"), env());
    assert.ok(one);
    history.record({ before: rows, after: one.rows, selBefore: undefined, selAfter: undefined });
    history.undo(one.rows);
    assert.equal(history.canRedo, true);
    history.record({ before: rows, after: one.rows, selBefore: undefined, selAfter: undefined });
    assert.equal(history.canRedo, false);
  });
  it("undo of a type change restores the code cell with its outputs", () => {
    const rows = abc();
    const done = changeType("markdown")(rows, single("a"), env());
    assert.ok(done);
    const back = reapply(done.rows, done.rows, rows);
    assert.equal(back[0], rows[0]);
  });
});

/** A server with one notebook, to prove the operations through the document the view holds. */
function doc(extra: NbCell[] = []) {
  const notebook = {
    cells: [code("ia", "a = 1"), markdown("ib", "# b"), code("ic", "c = 3"), ...extra],
    metadata: {},
    nbformat: 4,
    nbformat_minor: 5,
  } as unknown as Notebook;
  const io: DocIO = {
    read: async () => ({ revision: "r1", notebook, kernel: { available: false } as never }),
    save: async () => ({ revision: "r2" }),
  };
  let notified = 0;
  const open = new OpenDoc("analysis/a.ipynb", io, () => notified++);
  return { open, notified: () => notified };
}

describe("the document applies operations, marks them unsaved and undoes them", () => {
  it("every structural change marks the notebook unsaved, and undoing all of them marks it saved", async () => {
    const { open } = doc();
    await open.load();
    assert.equal(open.state.dirty, false);
    const [a, b] = open.state.rows;
    assert.ok(a && b);
    open.perform(deleteCells, single(a.key));
    assert.equal(open.state.dirty, true);
    open.undo();
    assert.equal(open.state.dirty, false, "the same cells again, nothing to save");
    open.perform(insertCell("below"), single(a.key));
    assert.equal(open.state.dirty, true);
    open.undo();
    open.perform(changeType("raw"), single(b.key));
    assert.equal(open.state.dirty, true);
    open.undo();
    open.perform(moveBlock(1), single(a.key));
    assert.equal(open.state.dirty, true);
    open.undo();
    assert.equal(open.state.dirty, false);
    open.redo();
    assert.equal(open.state.dirty, true, "redo of the move");
  });
  it("undo of a delete returns the cell with its outputs and run record to the same place", async () => {
    const { open } = doc();
    await open.load();
    const rows = open.state.rows;
    const gone = rows[2];
    assert.ok(gone);
    open.perform(deleteCells, single(gone.key));
    assert.equal(open.state.rows.length, 2);
    const back = open.undo();
    assert.deepEqual(back?.sel, single(gone.key));
    assert.equal(open.state.rows[2], gone);
    assert.equal(cellAt<{ execution_count: number }>(open.state.rows[2]).execution_count, 3);
  });
  it("the buttons' delete, move, add and duplicate are undoable too", async () => {
    const { open } = doc();
    await open.load();
    const [a, , c] = open.state.rows;
    assert.ok(a && c);
    open.remove(c.key);
    open.undo();
    assert.equal(open.state.rows[2], c);
    open.move(a.key, 1);
    assert.deepEqual(keysOf(open.state.rows).slice(0, 2), [open.state.rows[0]?.key, a.key]);
    open.undo();
    assert.equal(open.state.rows[0], a);
    const added = open.add("code", a.key);
    assert.equal(open.state.rows.length, 4);
    open.undo();
    assert.equal(open.state.rows.length, 3);
    assert.equal(
      open.state.rows.some((r) => r.key === added),
      false,
    );
    open.duplicate(a.key);
    open.undo();
    assert.equal(open.state.rows.length, 3);
  });
  it("a read of the file starts the history over", async () => {
    const { open } = doc();
    await open.load();
    const [a] = open.state.rows;
    assert.ok(a);
    open.perform(deleteCells, single(a.key));
    await open.load();
    assert.equal(open.undo(), undefined);
  });
  it("an operation with nothing to do changes nothing and is not an undo step", async () => {
    const { open, notified } = doc();
    await open.load();
    const before = notified();
    assert.equal(open.perform(mergeAbove, single(open.state.rows[0]?.key as string)), undefined);
    assert.equal(notified(), before);
    assert.equal(open.undo(), undefined);
  });
  it("a split and a merge of cells undo to the original cells", async () => {
    const { open } = doc();
    await open.load();
    const original = open.state.rows;
    const [a] = original;
    assert.ok(a);
    open.perform(splitAt(1), single(a.key));
    assert.equal(open.state.rows.length, 4);
    open.undo();
    assert.deepEqual(open.state.rows, original);
    open.perform(mergeSelected, single(a.key));
    assert.equal(open.state.rows.length, 2);
    open.undo();
    assert.deepEqual(open.state.rows, original);
  });
  it("a pasted cell is a new row with a new id, unsaved, and a cut cell pasted elsewhere keeps its outputs", async () => {
    const { open } = doc();
    await open.load();
    const [a, , c] = open.state.rows;
    assert.ok(a && c);
    const held = copyOf(open.state.rows, single(a.key));
    open.perform(pasteCells(held, "below"), single(c.key));
    const pasted = open.state.rows[3];
    assert.notEqual(pasted?.key, a.key);
    assert.notEqual(pasted?.cell.id, "ia");
    assert.equal(open.state.dirty, true);
    assert.deepEqual(
      cellAt<{ outputs: unknown }>(pasted).outputs,
      (a.cell as { outputs: unknown }).outputs,
    );
  });
});

describe("raw cells end to end", () => {
  it("a raw cell is made, kept as raw with its source, and made code again", () => {
    const rows = abc();
    const raw = changeType("raw")(rows, single("a"), env());
    const cell = raw?.rows[0]?.cell as unknown as Record<string, unknown>;
    assert.equal(cell.cell_type, "raw");
    assert.equal(cell.id, "ia");
    assert.equal(textOf(cell as unknown as NbCell), "a = 1");
    const text = JSON.parse(JSON.stringify(cell));
    assert.equal(text.cell_type, "raw");
  });
});
