import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import library from "./library.js";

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

test("library tools are read-only, sequential, explicit and start inactive", () => {
  const { pi, tools } = host();
  library(pi);
  assert.deepEqual([...tools.keys()], ["library_reference_tree", "library_keyword_groups", "library_author_proposals", "library_retrieve", "library_candidates"]);
  for (const tool of tools.values()) {
    assert.equal(tool.defaultActive, false);
    assert.equal(tool.executionMode, "sequential");
    assert.equal(tool.annotations?.readOnlyHint, true);
    for (const key of ["workspace", "libraryRoot"]) assert.ok(tool.parameters.required.includes(key));
  }
  assert.deepEqual(pi.getActiveTools(), []);
});

test("they are listed under lit and activate only when described", async () => {
  const { pi, tools } = host();
  library(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("call", { namespace: "lit" });
  const ids = found.details.capabilities.map((c) => c.capability);
  for (const expected of ["lit.authors", "lit.expand", "lit.keywords"]) assert.ok(ids.includes(expected), expected);
  await tools.get("capability_describe").execute("call", { capability: "lit.expand" });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_describe", "capability_search", "library_reference_tree"]);
});
