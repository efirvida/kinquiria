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

test("library tools are sequential, explicit and start inactive; only the additive library writes are not read-only", () => {
  const { pi, tools } = host();
  library(pi);
  assert.deepEqual([...tools.keys()], ["library_list_libraries", "library_search_across", "library_create", "library_register", "library_rename", "library_import_folder", "library_reference_tree", "library_keyword_groups", "library_author_proposals", "library_keyword_candidates", "library_bibliometrics", "library_network", "library_network_export", "library_retrieve", "library_candidates"]);
  const writes = ["library_create", "library_register", "library_rename", "library_import_folder"];
  const registryOnly = ["library_list_libraries", "library_search_across"];
  for (const tool of tools.values()) {
    assert.equal(tool.defaultActive, false);
    assert.equal(tool.executionMode, "sequential");
    assert.equal(tool.annotations?.readOnlyHint, !writes.includes(tool.name), tool.name);
    const keys = registryOnly.includes(tool.name) ? ["workspace", "registry"] : ["workspace", "libraryRoot"];
    for (const key of keys) assert.ok(tool.parameters.required.includes(key), `${tool.name} requires ${key}`);
  }
  assert.deepEqual(pi.getActiveTools(), []);
});

for (const [capability, name, option, maximum] of [
  ["lit.keyword_candidates", "library_keyword_candidates", "maxCandidates", 100],
  ["lit.bibliometrics", "library_bibliometrics", "top", 50],
]) test(`${name} is searchable and describing it activates only it`, async () => {
  const { pi, tools } = host();
  library(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("call", { namespace: "lit" });
  assert.ok(found.details.capabilities.some((c) => c.capability === capability));
  const tool = tools.get(name);
  assert.equal(tool.parameters.properties[option].minimum, 1);
  assert.equal(tool.parameters.properties[option].maximum, maximum);
  assert.match(tool.description, name === "library_keyword_candidates" ? /abstracts.*not stored/i : /counts.*denominators/i);
  await tools.get("capability_describe").execute("call", { capability });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_describe", "capability_search", name]);
});

for (const name of ["network", "network_export"]) test(`${name} is lazy and discoverable with counting and thresholds`, async () => {
  const { pi, tools } = host();
  library(pi);
  capabilities(pi);
  const tool = tools.get(`library_${name}`);
  assert.ok(tool);
  assert.deepEqual(tool.parameters.properties.counting.enum, ["full", "fractional"]);
  assert.equal(tool.parameters.properties.minOccurrences.minimum, 0);
  await tools.get("capability_describe").execute("call", { capability: `lit.${name}` });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_describe", "capability_search", `library_${name}`]);
});

test("they are listed under lit and activate only when described", async () => {
  const { pi, tools } = host();
  library(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("call", { namespace: "lit" });
  const ids = found.details.capabilities.map((c) => c.capability);
  for (const expected of ["lit.authors", "lit.expand", "lit.keywords", "lit.keyword_candidates", "lit.bibliometrics"]) assert.ok(ids.includes(expected), expected);
  await tools.get("capability_describe").execute("call", { capability: "lit.expand" });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_describe", "capability_search", "library_reference_tree"]);
});
