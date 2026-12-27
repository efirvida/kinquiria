import assert from "node:assert/strict";
import { test } from "node:test";
import { type ResultsCheckRead, resultsCheckTools } from "./results-check-tools.js";

const interval = { id: "R-00000001", title: "Interval of the slope", type: "table" as const };
const curve = { id: "R-00000002", title: "S-N curve", type: "figure" as const };
const DONE: ResultsCheckRead = {
  analyses: ["fit.py"],
  results: 2,
  last: {
    at: "2026-12-27T10:00:00.000Z",
    state: "done",
    analyses: [
      {
        path: "fit.py",
        state: "ok",
        results: [
          { ...interval, outcome: "different", values: 6, changed: 1, most: 0.01 },
          { ...curve, outcome: "same" },
        ],
      },
      { path: "old.py", state: "failed", error: "NameError: x", cell: 2, results: [] },
    ],
  },
};
async function run(read: ResultsCheckRead, allow = true, hasUI = true) {
  const asked: unknown[] = [];
  let runs = 0;
  const tool = resultsCheckTools({
    read: async () => read,
    run: async () => {
      runs += 1;
      return DONE;
    },
  }).find(({ name }) => name === "run_results_check");
  assert.ok(tool);
  const ui = {
    hasUI,
    confirm: async () => true,
    permit: async (_title: string, _message: string, permission: unknown) => {
      asked.push(permission);
      return allow;
    },
  };
  const { details } = await tool.execute({}, { ui });
  return { details: details as Record<string, unknown>, asked, runs: () => runs };
}

test("a run of everything asks the person first, and says what did not come out the same", async () => {
  const { details, asked, runs } = await run({ analyses: ["fit.py"], results: 2 });
  assert.deepEqual(asked, [{ kind: "analyses", analyses: ["fit.py"] }]);
  assert.equal(runs(), 1);
  assert.deepEqual(details.same, ["R-00000002"]);
  assert.deepEqual(details.different, [
    { analysis: "fit.py", ...interval, outcome: "different", values: 6, changed: 1, most: 0.01 },
  ]);
  assert.deepEqual(details.problems, [
    { analysis: "old.py", state: "failed", error: "NameError: x", cell: 2 },
  ]);
});

test("nothing runs when the person says no, is not there, or there is nothing to run", async () => {
  const now = { analyses: ["fit.py"], results: 1 };
  for (const [read, allow, hasUI, status] of [
    [now, false, true, "declined"],
    [now, true, false, "unavailable"],
    [{ analyses: [], results: 0 }, true, true, "nothing_to_run"],
    [{ ...now, unavailable: "no environment" }, true, true, "kernel_unavailable"],
  ] as const) {
    const { details, runs } = await run(read, allow, hasUI);
    assert.equal(details.status, status);
    assert.equal(runs(), 0);
  }
});
