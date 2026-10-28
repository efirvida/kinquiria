import assert from "node:assert/strict";
import { test } from "node:test";
import evidence from "./evidence.js";
import capabilities from "./capabilities.js";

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

test("evidence tools are registered but not declared at startup; the discovery tools are", () => {
  const { pi, tools } = host();
  evidence(pi);
  capabilities(pi);
  assert.ok(tools.has("evidence_extract_claims") && tools.has("evidence_verify_locator"));
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search"]);
});

test("describing evidence.verify_locator returns its real parameter schema and exposes only that tool", async () => {
  const { pi, tools } = host();
  evidence(pi);
  capabilities(pi);
  const { details } = await tools.get("capability_describe").execute("call", { capability: "evidence.verify_locator" });
  assert.equal(details.manifest.capability, "evidence.verify_locator");
  assert.deepEqual(details.parameters, tools.get("evidence_verify_locator").parameters);
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "evidence_verify_locator"]);
});
