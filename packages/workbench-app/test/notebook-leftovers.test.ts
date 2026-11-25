import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Env, single } from "../src/renderer/views/notebook/cellops.ts";
import {
  headingCollapsed,
  hiddenKeys,
  setAllCollapsed,
} from "../src/renderer/views/notebook/collapse.ts";
import type { DocIO } from "../src/renderer/views/notebook/document.ts";
import { OpenDoc } from "../src/renderer/views/notebook/document.ts";
import { commandFor, type Stroke } from "../src/renderer/views/notebook/keys.ts";
import { restartAsk, restartRemembered } from "../src/renderer/views/notebook/restart.ts";
import { sideBySideKeys, toggleSideBySide } from "../src/renderer/views/notebook/sidebyside.ts";
import type { NbCell, Notebook, Row } from "../src/renderer/views/notebook/types.ts";

/**
 * The leftovers of ADR-0064: Ctrl+Shift+←/→ (collapse / expand all headings, JupyterLab's `notebook:collapse-all-headings` and
 * `notebook:expand-all-headings`), Shift+R (`toggle-render-side-by-side-current`) and the restart question's variants and memory.
 */
const code = (id: string, source: string): NbCell =>
  ({
    cell_type: "code",
    execution_count: 1,
    id,
    metadata: {},
    outputs: [],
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
const env = (): Env => ({ key: () => "n", id: () => undefined });
const stroke = (key: string, extra: Partial<Stroke> = {}): Stroke => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
});

const outline = (): Row[] => [
  row("hA", md("iA", "# A")),
  row("a1", code("i1", "a1 = 1")),
  row("hA1", md("iA1", "## A.1", true)),
  row("a2", md("i2", "prose")),
  row("hB", md("iB", "# B")),
  row("b1", code("i3", "b1 = 3")),
];
const collapsedCount = (rows: readonly Row[]) =>
  rows.filter((r) => headingCollapsed(r.cell)).length;

describe("Ctrl+Shift+← and Ctrl+Shift+→", () => {
  const cmd = (s: Stroke) => commandFor(s, undefined, 0);
  it("map to collapse all and expand all, and are taken by the page", () => {
    for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
      assert.deepEqual(cmd(stroke("ArrowLeft", { shiftKey: true, ...mod })), {
        command: "collapseAll",
        taken: true,
      });
      assert.deepEqual(cmd(stroke("ArrowRight", { shiftKey: true, ...mod })), {
        command: "expandAll",
        taken: true,
      });
    }
    assert.equal(cmd(stroke("ArrowLeft", { ctrlKey: true })).taken, false);
    assert.equal(cmd(stroke("ArrowLeft")).command, "headingLeft");
  });
  it("collapse every heading and only headings; expanding opens them all", () => {
    const rows = outline();
    const done = setAllCollapsed(true)(rows, single("a1"), env());
    assert.ok(done);
    assert.deepEqual(
      done.rows.map((r) => headingCollapsed(r.cell)),
      [true, false, true, false, true, false],
    );
    assert.equal(done.rows[1], rows[1], "a code cell is not touched");
    assert.deepEqual(
      done.sel,
      single("hA"),
      "the active cell was hidden: the heading that hides it is selected",
    );
    const kept = setAllCollapsed(true)(rows, single("hB"), env());
    assert.deepEqual(kept?.sel, single("hB"), "a heading that is shown stays selected");
    assert.deepEqual([...hiddenKeys(done.rows)], ["a1", "hA1", "a2", "b1"]);
    assert.equal(setAllCollapsed(true)(done.rows, single("hA"), env()), undefined);
    const back = setAllCollapsed(false)(done.rows, single("hA"), env());
    assert.ok(back);
    assert.equal(collapsedCount(back.rows), 0);
    assert.deepEqual(back.rows[0]?.cell.metadata, {}, "expanding leaves no key behind");
    assert.equal(setAllCollapsed(false)(back.rows, single("hA"), env()), undefined);
  });
  it("is one undo step: Z brings every heading back, Shift+Z collapses them again", async () => {
    const notebook = {
      cells: [md("iA", "# A"), code("i1", "x"), md("iB", "# B")],
      metadata: {},
      nbformat: 4,
      nbformat_minor: 5,
    } as unknown as Notebook;
    const io: DocIO = {
      read: async () => ({ revision: "r", notebook, kernel: { available: false } as never }),
      save: async () => ({ revision: "r2" }),
    };
    const open = new OpenDoc("a.ipynb", io, () => undefined);
    await open.load();
    const head = open.state.rows[0];
    assert.ok(head);
    open.perform(setAllCollapsed(true), single(head.key));
    assert.equal(open.state.dirty, true);
    assert.equal(collapsedCount(open.state.rows), 2);
    open.undo();
    assert.equal(collapsedCount(open.state.rows), 0);
    open.redo();
    assert.equal(collapsedCount(open.state.rows), 2);
  });
});

describe("Shift+R, a Markdown cell beside its source", () => {
  it("is mapped in command mode", () => {
    assert.equal(commandFor(stroke("R", { shiftKey: true }), undefined, 0).command, "sideBySide");
    assert.equal(commandFor(stroke("r"), undefined, 0).command, "toRaw");
  });
  it("turns the selected Markdown cells on, all of them, and off when every one is on; code cells are left out", () => {
    const rows = [row("m1", md("a", "x")), row("c", code("b", "y")), row("m2", md("c", "z"))];
    const sel = { active: "m1", from: "m1", to: "m2" };
    const on = toggleSideBySide(rows, sel, new Set());
    assert.deepEqual([...on], ["m1", "m2"]);
    const part = toggleSideBySide(rows, sel, new Set(["m1"]));
    assert.deepEqual([...part].sort(), ["m1", "m2"], "one key press leaves one state");
    assert.deepEqual([...toggleSideBySide(rows, sel, on)], []);
    assert.equal(toggleSideBySide(rows, single("c"), new Set(["m1"])).size, 1);
  });
  it("forgets a cell that is gone", () => {
    const rows = [row("m1", md("a", "x"))];
    assert.deepEqual([...sideBySideKeys(rows, new Set(["m1", "gone"]))], ["m1"]);
  });
});

describe("the restart question", () => {
  it("is one dialog for three actions, each with its words", () => {
    assert.deepEqual(restartAsk("restart", "a.ipynb"), {
      title: "Restart the kernel?",
      note: "Restart the kernel of a.ipynb? All variables will be lost.",
      confirm: "Restart",
    });
    assert.deepEqual(restartAsk("runAll", "a.ipynb"), {
      title: "Restart the kernel and run all cells?",
      note: "Restart the kernel of a.ipynb and run all cells? All variables will be lost.",
      confirm: "Restart and run all",
    });
    assert.deepEqual(restartAsk("clearOutputs", "a.ipynb"), {
      title: "Restart the kernel and clear all outputs?",
      note: "Restart the kernel of a.ipynb and clear all outputs? All variables will be lost.",
      confirm: "Restart and clear outputs",
    });
  });
  it("is remembered when the permissions list a restart, everywhere", () => {
    assert.equal(restartRemembered([]), false);
    assert.equal(restartRemembered([{ kind: "run", scope: "everywhere" }]), false);
    assert.equal(restartRemembered([{ kind: "restart", scope: "everywhere" }]), true);
  });
});
