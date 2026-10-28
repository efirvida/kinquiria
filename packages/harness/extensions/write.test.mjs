import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import write from "./write.js";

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

test("write tools start inactive and say whether they change the scientific record", () => {
  const { pi, tools } = host();
  write(pi);
  assert.deepEqual([...tools.keys()], ["ledger_promote_draft", "ledger_retract_source", "library_import_run", "library_bind_concept"]);
  for (const tool of tools.values()) {
    assert.equal(tool.defaultActive, false);
    assert.equal(tool.executionMode, "sequential");
    assert.equal(tool.annotations.readOnlyHint, false);
  }
  assert.equal(tools.get("ledger_promote_draft").annotations.destructiveHint, true);
  assert.equal(tools.get("ledger_retract_source").annotations.destructiveHint, true);
  assert.equal(tools.get("library_import_run").annotations.destructiveHint, false);
  assert.deepEqual(pi.getActiveTools(), []);
});

test("promoting and retracting refuse without a person, and never reach the ledger", async () => {
  const { pi, tools } = host();
  write(pi);
  const noUi = { hasUI: false };
  await assert.rejects(tools.get("ledger_promote_draft").execute("c", { workspace: "/nonexistent", ledgerRoot: "r", draftId: "C-1" }, undefined, undefined, noUi), /needs a person/);
  await assert.rejects(tools.get("ledger_retract_source").execute("c", { workspace: "/nonexistent", ledgerRoot: "r", sourceId: "S-1", reason: "withdrawn" }, undefined, undefined, noUi), /needs a person/);
});

test("they appear in the registry and activate only when described", async () => {
  const { pi, tools } = host();
  write(pi);
  capabilities(pi);
  await tools.get("capability_describe").execute("c", { capability: "prov.retract" });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "ledger_retract_source"]);
});
