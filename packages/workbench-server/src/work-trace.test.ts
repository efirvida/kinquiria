import assert from "node:assert/strict";
import { test } from "node:test";
import { workDetail } from "./work-trace.js";

test("the trace says what the work did in words, by kind, and why it failed", () => {
  const steps = [
    { tool: "read", item: "a.csv" },
    { tool: "script_read", item: "analysis/fit.py" },
    { tool: "read", item: "a.csv" },
    { tool: "discover_run", item: "adhesive fatigue" },
    { tool: "discover_get" },
    { tool: "execute_cell" },
    { tool: "some_new_tool", item: "x" },
  ];
  assert.equal(
    workDetail(steps, "It was stopped."),
    "Read a.csv, analysis/fit.py. Searched online 2 times. Ran a notebook cell. It was stopped.",
  );
  const many = Array.from({ length: 7 }, (_, at) => ({ tool: "read", item: `${at}.md` }));
  assert.equal(workDetail(many), "Read 7 files.");
  assert.equal(workDetail([{ tool: "some_new_tool" }]), undefined);
  assert.equal(workDetail([{ tool: "read" }]), "Read a file.");
});
