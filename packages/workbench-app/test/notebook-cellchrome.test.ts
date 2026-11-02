import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agentWaiting,
  cellLabel,
  countOf,
  failingLine,
  hasRun,
  outcomeOf,
  richKind,
} from "../src/renderer/views/notebook/cellchrome.ts";
import { Docs } from "../src/renderer/views/notebook/docs.ts";
import type { DocIO } from "../src/renderer/views/notebook/document.ts";
import type { NbCell, NbOutput, Notebook } from "../src/renderer/views/notebook/types.ts";

const code = (count: number | null, extra: Record<string, unknown> = {}): NbCell =>
  ({
    cell_type: "code",
    id: "a",
    metadata: {},
    execution_count: count,
    outputs: [],
    source: ["x = 1"],
    ...extra,
  }) as unknown as NbCell;
const md = { cell_type: "markdown", id: "m", metadata: {}, source: ["# t"] } as unknown as NbCell;
const error = (traceback: string[]) =>
  ({ output_type: "error", ename: "ValueError", evalue: "bad", traceback }) as unknown as NbOutput;
const display = (data: Record<string, unknown>) =>
  ({ output_type: "display_data", metadata: {}, data }) as unknown as NbOutput;

const label = (over: Partial<Parameters<typeof cellLabel>[0]> = {}) =>
  cellLabel({
    kind: "code",
    agent: false,
    count: null,
    ran: false,
    outcome: "none",
    selected: false,
    ...over,
  });

describe("the region name is the mockup's", () => {
  it("names a code cell by its run, with failed and selected after it", () => {
    assert.equal(label({ count: 1, outcome: "ok" }), "Code cell, run 1");
    assert.equal(label({ count: 2, outcome: "ok", selected: true }), "Code cell, run 2, selected");
    assert.equal(label({ count: 3, outcome: "fail" }), "Code cell, run 3, failed");
    assert.equal(
      label({ count: 3, outcome: "fail", selected: true }),
      "Code cell, run 3, failed, selected",
    );
  });
  it("names the agent's cell that has not run", () => {
    assert.equal(label({ agent: true }), "Code cell written by the agent, not run");
    assert.equal(
      label({ agent: true, selected: true }),
      "Code cell written by the agent, not run, selected",
    );
  });
  it("says so when a cell ran and the kernel reported no number, or has not run", () => {
    assert.equal(label({ ran: true, outcome: "ok" }), "Code cell, run, number not recorded");
    assert.equal(label(), "Code cell, not run");
  });
  it("names Markdown and raw cells without a run", () => {
    assert.equal(label({ kind: "markdown" }), "Markdown cell");
    assert.equal(label({ kind: "raw", selected: true }), "Raw cell, selected");
  });
});

describe("what a cell's run is", () => {
  it("counts from the file and tells a run from a cell that never ran", () => {
    assert.equal(countOf(code(4)), 4);
    assert.equal(countOf(code(null)), null);
    assert.equal(countOf(md), null);
    assert.equal(hasRun(code(null), false), false);
    assert.equal(hasRun(code(null), true), true);
    assert.equal(hasRun(code(2), false), true);
  });
  it("takes the session's run first, then what the file shows", () => {
    assert.equal(outcomeOf(code(2), false, [], undefined), "ok");
    assert.equal(outcomeOf(code(2), false, [error([])], undefined), "fail");
    assert.equal(outcomeOf(code(null), false, [], undefined), "none");
    assert.equal(outcomeOf(code(2), false, [error([])], "ok"), "ok");
    assert.equal(outcomeOf(code(null), false, [], "running"), "running");
    assert.equal(outcomeOf(code(null), false, [], "error"), "fail");
    assert.equal(outcomeOf(code(null), false, [], "cancelled"), "stopped");
    assert.equal(outcomeOf(code(null), false, [], "unavailable"), "stopped");
  });
  it("shows the agent's bar only for an agent cell that has not run", () => {
    assert.equal(agentWaiting(true, code(null), false), true);
    assert.equal(agentWaiting(true, code(1), false), false);
    assert.equal(agentWaiting(true, code(null), true), false);
    assert.equal(agentWaiting(false, code(null), false), false);
    assert.equal(agentWaiting(true, md, false), false);
  });
});

describe("the failing line", () => {
  it("reads the line of the cell's own frame from the traceback", () => {
    assert.equal(failingLine([error(["\u001b[0;31mCell\u001b[0m In[3], line 12", "boom"])]), 12);
    assert.equal(failingLine([error(['File "<ipython-input-5-abc>", line 7, in <module>'])]), 7);
  });
  it("names no line when the traceback names none of the cell's frames", () => {
    assert.equal(failingLine([error(['File "/usr/lib/x.py", line 3, in f'])]), undefined);
    assert.equal(failingLine([]), undefined);
  });
});

describe("which outputs a note or a reference can come from", () => {
  it("is a figure for an image and a table for HTML that holds one", () => {
    assert.equal(richKind(display({ "image/png": "AAAA" })), "figure");
    assert.equal(richKind(display({ "image/svg+xml": ["<svg/>"] })), "figure");
    assert.equal(richKind(display({ "text/html": ["<table><tr></tr></table>"] })), "table");
    assert.equal(richKind(display({ "text/html": "<p>hello</p>" })), undefined);
    assert.equal(richKind(display({ "text/plain": "x" })), undefined);
    assert.equal(
      richKind({ output_type: "stream", name: "stdout", text: ["x"] } as unknown as NbOutput),
      undefined,
    );
  });
});

describe("Duplicate cell", () => {
  const notebook = (minor: number): Notebook =>
    ({
      cells: [
        code(3, {
          outputs: [display({ "text/plain": "old" })],
          metadata: { kinquiria: { origin: "agent" }, tags: ["t"] },
        }),
        md,
      ],
      metadata: {},
      nbformat: 4,
      nbformat_minor: minor,
    }) as unknown as Notebook;
  const open = async (minor: number) => {
    const io: DocIO = {
      read: async () => ({ revision: "r1", notebook: notebook(minor), kernel: {} as never }),
      save: async () => ({ revision: "r2" }),
    };
    const docs = new Docs(io);
    docs.open("a.ipynb");
    await new Promise((resolve) => setImmediate(resolve));
    const doc = docs.get("a.ipynb");
    assert.ok(doc);
    return doc;
  };

  it("puts a copy right after the cell: same source and metadata, a new id, no count, no outputs", async () => {
    const doc = await open(5);
    const key = doc.state.rows[0]?.key ?? "";
    const copy = doc.duplicate(key);
    assert.ok(copy);
    const rows = doc.state.rows;
    assert.equal(rows.length, 3);
    assert.equal(rows[1]?.key, copy);
    const made = rows[1]?.cell as unknown as Record<string, unknown>;
    assert.deepEqual(made.source, ["x = 1"]);
    assert.deepEqual(made.metadata, { kinquiria: { origin: "agent" }, tags: ["t"] });
    assert.equal(made.execution_count, null);
    assert.deepEqual(made.outputs, []);
    assert.equal(typeof made.id, "string");
    assert.notEqual(made.id, "a");
    assert.equal(rows[1]?.ran, false);
    assert.equal(doc.state.dirty, true);
    // The original is untouched.
    const original = rows[0];
    assert.ok(original);
    assert.equal((original.cell as unknown as Record<string, unknown>).execution_count, 3);
  });

  it("gives no id in a file whose format has none, and copies a Markdown cell without a count", async () => {
    const doc = await open(4);
    const copy = doc.duplicate(doc.state.rows[1]?.key ?? "");
    assert.ok(copy);
    const made = doc.state.rows[2]?.cell as unknown as Record<string, unknown>;
    assert.equal("id" in made, false);
    assert.equal(made.cell_type, "markdown");
    assert.equal("execution_count" in made, false);
    assert.deepEqual(made.source, ["# t"]);
  });

  it("does nothing for a cell that is not there", async () => {
    const doc = await open(5);
    assert.equal(doc.duplicate("nope"), undefined);
    assert.equal(doc.state.rows.length, 2);
  });
});
