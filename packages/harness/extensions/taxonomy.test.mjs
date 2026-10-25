import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import taxonomy from "./taxonomy.js";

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

test("taxonomy tools start inactive; reading is read-only and approving needs a person", async () => {
  const { pi, tools } = host();
  taxonomy(pi);
  assert.deepEqual([...tools.keys()], ["library_taxonomy", "library_propose_taxonomy", "library_approve_taxonomy"]);
  for (const tool of tools.values()) assert.equal(tool.defaultActive, false);
  assert.equal(tools.get("library_taxonomy").annotations.readOnlyHint, true);
  await assert.rejects(
    tools.get("library_approve_taxonomy").execute("c", { workspace: "/nonexistent", libraryRoot: "r", taxonomyVersionId: "X-0001" }, undefined, undefined, { hasUI: false }),
    /needs a person/,
  );
});

test("the registry lists them under lit, and describing one exposes only that tool", async () => {
  const { pi, tools } = host();
  taxonomy(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("c", { namespace: "lit" });
  const ids = found.details.capabilities.map((c) => c.capability);
  for (const id of ["lit.taxonomy", "lit.propose_taxonomy", "lit.approve_taxonomy"]) assert.ok(ids.includes(id), id);
  await tools.get("capability_describe").execute("c", { capability: "lit.taxonomy" });
  assert.ok(pi.getActiveTools().includes("library_taxonomy"));
  assert.ok(!pi.getActiveTools().includes("library_approve_taxonomy"));
});
