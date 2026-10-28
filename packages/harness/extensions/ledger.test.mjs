import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import evidence from "./evidence.js";
import ledger from "./ledger.js";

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

const NAMES = ["ledger_lineage", "ledger_impact", "ledger_stale", "ledger_drift", "ledger_findings"];

test("ledger tools are read-only, sequential, take explicit inputs and start inactive", () => {
  const { pi, tools } = host();
  ledger(pi);
  assert.deepEqual([...tools.keys()], NAMES);
  for (const tool of tools.values()) {
    assert.equal(tool.defaultActive, false);
    assert.equal(tool.executionMode, "sequential");
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.destructiveHint, false);
    for (const key of ["workspace", "ledgerRoot"]) assert.ok(tool.parameters.required.includes(key));
  }
  assert.deepEqual(pi.getActiveTools(), []);
});

test("the capability registry lists them under evidence and prov, and describing one exposes only that tool", async () => {
  const { pi, tools } = host();
  evidence(pi);
  ledger(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("call", { namespace: "prov" });
  const ids = found.details.capabilities.map((c) => c.capability);
  for (const expected of ["prov.drift", "prov.staleness", "prov.findings"]) assert.ok(ids.includes(expected), expected);
  const { details } = await tools.get("capability_describe").execute("call", { capability: "evidence.lineage" });
  assert.equal(details.tool, "ledger_lineage");
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "ledger_lineage"]);
});
