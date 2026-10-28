import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import record from "./record.js";

function host() {
  const tools = new Map();
  let active = new Set();
  const pi = {
    registerTool(tool) { tools.set(tool.name, tool); if (tool.defaultActive !== false) active.add(tool.name); },
    getAllTools: () => [...tools.values()].map(({ name, description, parameters }) => ({ name, description, parameters })),
    getActiveTools: () => [...active],
    setActiveTools(names) { active = new Set(names.filter((n) => tools.has(n))); },
  };
  return { pi, tools };
}

test("record tools start inactive, sequential and explicit about the workspace", () => {
  const { pi, tools } = host();
  record(pi);
  assert.deepEqual([...tools.keys()], ["ledger_handoff", "writing_build", "scout_check_refs"]);
  for (const tool of tools.values()) {
    assert.equal(tool.defaultActive, false);
    assert.equal(tool.executionMode, "sequential");
    assert.ok(tool.parameters.required.includes("workspace"));
    assert.equal(tool.annotations.openWorldHint, false);
  }
  assert.deepEqual(pi.getActiveTools(), []);
});

test("they are in the registry and activate only when described", async () => {
  const { pi, tools } = host();
  record(pi);
  capabilities(pi);
  await tools.get("capability_describe").execute("c", { capability: "manuscript.check" });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "writing_build"]);
});
