import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import curation from "./curation.js";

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

const NAMES = [
  "library_propose_equivalence",
  "library_equivalence_queue",
  "library_decide_equivalence",
  "library_unbind_concept",
  "library_decide_authors",
  "library_add_orcid_aliases",
  "library_resolve_affiliation",
  "library_decide_affiliation",
];
const PERSON = ["library_decide_equivalence", "library_unbind_concept", "library_decide_authors", "library_decide_affiliation"];

test("curation tools start inactive; every decision tool refuses without a person", async () => {
  const { pi, tools } = host();
  curation(pi);
  assert.deepEqual([...tools.keys()], NAMES);
  for (const tool of tools.values()) assert.equal(tool.defaultActive, false);
  assert.equal(tools.get("library_equivalence_queue").annotations.readOnlyHint, true);
  const params = {
    library_decide_equivalence: { proposalId: "EP-0001", decision: "accept" },
    library_unbind_concept: { conceptId: "N-0001" },
    library_decide_authors: { authorIds: ["P-0001", "P-0002"], decision: "same-person" },
    library_decide_affiliation: { proposalId: "AP-0001", ror: null },
  };
  for (const name of PERSON)
    await assert.rejects(
      tools.get(name).execute("c", { workspace: "/nonexistent", libraryRoot: "r", ...params[name] }, undefined, undefined, { hasUI: false }),
      /needs a person/,
      name,
    );
});

test("the registry lists them under lit, and describing one exposes only that tool", async () => {
  const { pi, tools } = host();
  curation(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("c", { namespace: "lit" });
  const ids = found.details.capabilities.map((c) => c.capability);
  for (const id of ["lit.propose_equivalence", "lit.equivalence_queue", "lit.decide_equivalence", "lit.unbind_concept", "lit.decide_authors", "lit.orcid_aliases", "lit.resolve_affiliation", "lit.decide_affiliation"])
    assert.ok(ids.includes(id), id);
  await tools.get("capability_describe").execute("c", { capability: "lit.equivalence_queue" });
  assert.ok(pi.getActiveTools().includes("library_equivalence_queue"));
  assert.ok(!pi.getActiveTools().includes("library_decide_equivalence"));
});
