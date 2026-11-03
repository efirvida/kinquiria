import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runCount } from "../src/renderer/views/notebook/chrome.ts";
import { cellsToRun, runAll } from "../src/renderer/views/notebook/runAll.ts";
import type { Phase, Row } from "../src/renderer/views/notebook/types.ts";

const code = (key: string, source: string): Row =>
  ({ key, ran: false, cell: { cell_type: "code", source, metadata: {}, outputs: [] } }) as Row;
const markdown = (key: string): Row =>
  ({ key, ran: false, cell: { cell_type: "markdown", source: "# hi", metadata: {} } }) as Row;

const harness = (rows: Row[], phases: Record<string, Phase | undefined> = {}) => {
  const started: string[] = [];
  let stop = false;
  return {
    started,
    stop: () => {
      stop = true;
    },
    run: (stopAfter?: string) =>
      runAll({
        keys: cellsToRun(rows),
        rowOf: (key) => rows.find((row) => row.key === key),
        run: async (row) => {
          started.push(row.key);
          if (row.key === stopAfter) stop = true;
          return row.key in phases ? phases[row.key] : "ok";
        },
        stopped: () => stop,
      }),
  };
};

describe("which cells Run all runs", () => {
  it("takes the code cells in order, and leaves out markdown and empty ones", () => {
    const rows = [
      code("a", "x = 1"),
      markdown("m"),
      code("b", "  \n"),
      code("c", ""),
      code("d", "y"),
    ];
    assert.deepEqual(cellsToRun(rows), ["a", "d"]);
  });
  it("includes cells the agent wrote", () => {
    const agent = code("g", "z = 3");
    (agent.cell.metadata as Record<string, unknown>).kinquiria = { origin: "agent" };
    assert.deepEqual(cellsToRun([code("a", "x"), agent]), ["a", "g"]);
  });
});

describe("running them", () => {
  it("runs every cell in order and counts them", async () => {
    const h = harness([code("a", "1"), markdown("m"), code("b", "2"), code("c", "3")]);
    assert.deepEqual(await h.run(), { ran: 3, end: "done" });
    assert.deepEqual(h.started, ["a", "b", "c"]);
  });
  it("stops at the first cell that errors, and that cell counts as run", async () => {
    const h = harness([code("a", "1"), code("b", "2"), code("c", "3")], { b: "error" });
    assert.deepEqual(await h.run(), { ran: 2, end: "error" });
    assert.deepEqual(h.started, ["a", "b"]);
  });
  it("stops at a cell that was cancelled", async () => {
    const h = harness([code("a", "1"), code("b", "2"), code("c", "3")], { a: "cancelled" });
    assert.deepEqual(await h.run(), { ran: 1, end: "cancelled" });
    assert.deepEqual(h.started, ["a"]);
  });
  it("stops at a cell the kernel refused or that failed to start", async () => {
    for (const phase of ["unavailable", "failed"] as const) {
      const h = harness([code("a", "1"), code("b", "2")], { a: phase });
      assert.deepEqual(await h.run(), { ran: 1, end: "error" });
    }
  });
  it("ends the sequence when stopped between cells, and when a cell could not start", async () => {
    const h = harness([code("a", "1"), code("b", "2"), code("c", "3")]);
    assert.deepEqual(await h.run("a"), { ran: 1, end: "stopped" });
    assert.deepEqual(h.started, ["a"]);
    const none = harness([code("a", "1"), code("b", "2")], { a: undefined });
    assert.deepEqual(await none.run(), { ran: 0, end: "stopped" });
  });
  it("skips a cell that was deleted or emptied while the sequence ran", async () => {
    const rows = [code("a", "1"), code("b", "2"), code("c", "3")];
    const started: string[] = [];
    const result = await runAll({
      keys: cellsToRun(rows),
      rowOf: (key) => rows.find((row) => row.key === key),
      run: async (row) => {
        started.push(row.key);
        rows.splice(1, 1);
        return "ok";
      },
      stopped: () => false,
    });
    assert.deepEqual(started, ["a", "c"]);
    assert.deepEqual(result, { ran: 2, end: "done" });
  });
  it("a notebook with nothing to run ends done with none run", async () => {
    assert.deepEqual(await harness([markdown("m")]).run(), { ran: 0, end: "done" });
  });
});

describe("the count in the toolbar", () => {
  it("counts a cell whose run ended in this session, even one that printed nothing", () => {
    const rows = [code("a", "1"), code("b", "2"), markdown("m")];
    assert.deepEqual(runCount(rows), { run: 0, code: 2 });
    assert.deepEqual(
      runCount(rows, (row) => row.key === "a"),
      { run: 1, code: 2 },
    );
  });
});
