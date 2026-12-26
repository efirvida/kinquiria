import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import discovery from "./discovery.js";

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

test("discovery tools start inactive, sequential, and say what they touch", () => {
  const { pi, tools } = host();
  discovery(pi);
  assert.deepEqual([...tools.keys()], ["discovery_credentials", "discovery_search", "discovery_acquire_fulltext", "library_plan_acquisition", "library_run_acquisition", "library_enrich_references", "library_extract_pdf_references", "library_extract_structure", "library_accept_candidate", "orcid_lookup", "library_how_cited"]);
  for (const tool of tools.values()) {
    assert.equal(tool.defaultActive, false);
    assert.equal(tool.executionMode, "sequential");
  }
  assert.equal(tools.get("discovery_search").annotations.openWorldHint, true);
  assert.equal(tools.get("discovery_credentials").annotations.destructiveHint, true);
  assert.deepEqual(pi.getActiveTools(), []);
});

test("PDF references stay local, write the library, and activate only when described", async () => {
  const { pi, tools } = host();
  discovery(pi);
  capabilities(pi);
  const tool = tools.get("library_extract_pdf_references");
  assert.ok(tool);
  assert.equal(tool.annotations.openWorldHint, false);
  assert.equal(tool.annotations.readOnlyHint, false);
  assert.equal(tool.annotations.idempotentHint, true);
  assert.deepEqual(tool.parameters.required, ["workspace", "libraryRoot", "sourceId"]);
  assert.ok(tool.parameters.properties.grobidUrl);
  assert.equal(tool.defaultActive, false);
  const described = await tools.get("capability_describe").execute("call", { capability: "doc.references_extract_pdf" });
  assert.ok(JSON.stringify(described).includes("GROBID"));
  assert.ok(pi.getActiveTools().includes("library_extract_pdf_references"));
});

test("ORCID lookup is read-only, bounded, searchable under doc and activates alone", async () => {
  const { pi, tools } = host();
  discovery(pi);
  capabilities(pi);
  const tool = tools.get("orcid_lookup");
  assert.deepEqual(tool.parameters.required, ["orcid", "requestBudget"]);
  assert.equal(tool.parameters.properties.requestBudget.minimum, 1);
  assert.equal(tool.parameters.properties.requestBudget.maximum, 2);
  assert.equal(tool.annotations.openWorldHint, true);
  assert.equal(tool.annotations.readOnlyHint, true);
  const found = await tools.get("capability_search").execute("call", { namespace: "doc" });
  assert.ok(found.details.capabilities.some((c) => c.capability === "doc.orcid_record"));
  await tools.get("capability_describe").execute("call", { capability: "doc.orcid_record" });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "orcid_lookup"]);
});

test("how a source is cited is read-only, bounded, and says that a label is not support", async () => {
  const { pi, tools } = host();
  discovery(pi);
  capabilities(pi);
  const tool = tools.get("library_how_cited");
  assert.deepEqual(tool.parameters.required, ["workspace", "libraryRoot", "sourceId", "requestBudget"]);
  assert.deepEqual([tool.parameters.properties.requestBudget.minimum, tool.parameters.properties.requestBudget.maximum], [0, 10]);
  assert.deepEqual([tool.annotations.readOnlyHint, tool.annotations.openWorldHint], [true, true]);
  assert.match(tool.description, /NEVER means that a work supports or contradicts/);
  await tools.get("capability_describe").execute("call", { capability: "lit.how_cited" });
  assert.ok(pi.getActiveTools().includes("library_how_cited"));
});

test("a search cannot be issued without a request budget, and a credential value has no parameter to travel in", () => {
  const { pi, tools } = host();
  discovery(pi);
  assert.ok(tools.get("discovery_search").parameters.required.includes("requestBudget"));
  assert.equal(tools.get("discovery_search").parameters.properties.requestBudget.maximum, 50);
  const credentialParams = Object.keys(tools.get("discovery_credentials").parameters.properties);
  assert.deepEqual(credentialParams.sort(), ["action", "name"]);
});

test("batch acquisition tools are bounded, inactive and exposed only by description", async () => {
  const { pi, tools } = host();
  discovery(pi);
  capabilities(pi);
  const plan = tools.get("library_plan_acquisition");
  const run = tools.get("library_run_acquisition");
  assert.equal(plan.annotations.readOnlyHint, true);
  assert.equal(plan.annotations.openWorldHint, false);
  assert.equal(run.annotations.readOnlyHint, false);
  assert.equal(run.annotations.openWorldHint, true);
  // The model no longer chooses the budget: each work has its own cap; requestBudget only lowers the total.
  assert.ok(!run.parameters.required.includes("requestBudget"));
  assert.ok(run.parameters.required.includes("maxSources"));
  assert.equal(run.parameters.properties.requestBudget.maximum, 300);
  assert.equal(run.parameters.properties.maxSources.maximum, 100);
  const found = await tools.get("capability_search").execute("call", { namespace: "doc" });
  for (const capability of ["doc.fetch_plan", "doc.fetch_batch"]) assert.ok(found.details.capabilities.some((c) => c.capability === capability));
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search"]);
  await tools.get("capability_describe").execute("call", { capability: "doc.fetch_plan" });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "library_plan_acquisition"]);
  await tools.get("capability_describe").execute("call", { capability: "doc.fetch_batch" });
  assert.ok(pi.getActiveTools().includes("library_run_acquisition"));
});

test("a credential cannot be set from a session without a person to ask", async () => {
  const { pi, tools } = host();
  discovery(pi);
  await assert.rejects(
    tools.get("discovery_credentials").execute("call", { action: "set", name: "SCOPUS_API_KEY" }, undefined, undefined, { hasUI: false }),
    /interactive session/,
  );
});

test("they are listed under lit and activate only when described", async () => {
  const { pi, tools } = host();
  discovery(pi);
  capabilities(pi);
  await tools.get("capability_describe").execute("call", { capability: "lit.search" });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "discovery_search"]);
});

test("acquiring full text needs a budget and a source, writes to a library, and reaches the open network", async () => {
  const { pi, tools } = host();
  discovery(pi);
  capabilities(pi);
  const tool = tools.get("discovery_acquire_fulltext");
  assert.deepEqual([...tool.parameters.required].sort(), ["libraryRoot", "requestBudget", "sourceId", "workspace"]);
  assert.equal(tool.parameters.properties.requestBudget.maximum, 30);
  assert.equal(tool.annotations.openWorldHint, true);
  assert.equal(tool.annotations.readOnlyHint, false);
  assert.equal(tool.defaultActive, false);
  await tools.get("capability_describe").execute("call", { capability: "doc.fetch" });
  assert.ok(pi.getActiveTools().includes("discovery_acquire_fulltext"));
});

test("library_extract_structure is lazy, local-only and listed under doc", async () => {
  const { pi, tools } = host();
  discovery(pi);
  capabilities(pi);
  const tool = tools.get("library_extract_structure");
  assert.equal(tool.defaultActive, false);
  assert.match(tool.description, /never leaves the machine/);
  assert.match(tool.description, /consolidat/i);
  const found = await tools.get("capability_search").execute("c", { namespace: "doc" });
  assert.ok(found.details.capabilities.some((c) => c.capability === "doc.structure_extract_pdf"));
});
