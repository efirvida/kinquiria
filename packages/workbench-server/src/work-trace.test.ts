import assert from "node:assert/strict";
import { test } from "node:test";
import { workDone, workOf } from "./work-trace.js";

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

test("the conversation says of each tool what it does: what changes or suggests is never said to look", () => {
  const does = (tool: string) => {
    const { does: is, place } = workOf(tool);
    return place === undefined ? is : `${is} ${place}`;
  };
  assert.deepEqual(
    [
      "notebook_insert",
      "notebook_read",
      "manuscript_suggest",
      "note_suggest_tags",
      "file_suggest",
    ].map(does),
    ["write", "look notebooks", "suggest", "suggest", "suggest"],
  );
  assert.deepEqual(
    ["library_retrieve", "library_accept_candidate", "discover_run", "compute_execute", "new"].map(
      does,
    ),
    ["look library", "write", "search", "run", "other"],
  );
  // What is written on another computer is not said to be in the project; what is copied from there is.
  const there = { folder: "f-1", path: "scripts/lap.slurm" };
  assert.equal(workOf("script_edit", there).does, "write-there");
  assert.equal(workOf("notebook_insert", there).does, "write-there");
  assert.equal(workOf("script_edit", { path: "fit.py" }).does, "write");
  assert.equal(workOf("folders_send", there).does, "write-there");
  assert.equal(workOf("folders_copy", there).does, "write");
});
