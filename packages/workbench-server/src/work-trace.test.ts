import assert from "node:assert/strict";
import { test } from "node:test";
import { workDone } from "./work-trace.js";

test("the trace says what the work did by kind, with the files it read when they are few", () => {
  const steps = [
    { tool: "read", item: "a.csv" },
    { tool: "script_read", item: "analysis/fit.py" },
    { tool: "read", item: "a.csv" },
    { tool: "discover_run", item: "adhesive fatigue" },
    { tool: "discover_get" },
    { tool: "execute_cell" },
    { tool: "some_new_tool", item: "x" },
  ];
  assert.deepEqual(workDone(steps), [
    { kind: "read", count: 2, places: ["a.csv", "analysis/fit.py"] },
    { kind: "online", count: 2 },
    { kind: "run-cell", count: 1 },
  ]);
  const many = Array.from({ length: 7 }, (_, at) => ({ tool: "read", item: `${at}.md` }));
  assert.deepEqual(workDone(many), [{ kind: "read", count: 7 }]);
  assert.deepEqual(workDone([{ tool: "some_new_tool" }]), []);
  assert.deepEqual(workDone([{ tool: "read" }]), [{ kind: "read", count: 1 }]);
});
