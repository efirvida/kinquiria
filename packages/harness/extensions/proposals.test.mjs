import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import proposals from "./proposals.js";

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

test("proposal tools start inactive; only proposal_decide changes a file, and only through a person", () => {
  const { pi, tools } = host();
  proposals(pi);
  assert.deepEqual([...tools.keys()], ["propose_change", "proposal_list", "proposal_decide"]);
  for (const tool of tools.values()) { assert.equal(tool.defaultActive, false); assert.equal(tool.executionMode, "sequential"); }
  assert.equal(tools.get("proposal_list").annotations.readOnlyHint, true);
  assert.equal(tools.get("proposal_decide").annotations.destructiveHint, true);
  assert.match(tools.get("propose_change").description, /changes no file/i);
});

test("the registry lists them under manuscript, and describing one exposes only that tool", async () => {
  const { pi, tools } = host();
  proposals(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("c", { namespace: "manuscript" });
  const ids = found.details.capabilities.map((c) => c.capability);
  for (const id of ["manuscript.propose_change", "manuscript.proposals", "manuscript.decide_proposal"]) assert.ok(ids.includes(id), id);
  await tools.get("capability_describe").execute("c", { capability: "manuscript.propose_change" });
  assert.ok(pi.getActiveTools().includes("propose_change"));
  assert.ok(!pi.getActiveTools().includes("proposal_decide"));
});

test("end to end through the tools: propose changes nothing; deciding without a person refuses", async () => {
  const { pi, tools } = host();
  proposals(pi);
  const workspace = mkdtempSync(join(tmpdir(), "proposal-tools-"));
  try {
    mkdirSync(join(workspace, "notes"));
    writeFileSync(join(workspace, "notes/a.md"), "alpha beta\n");
    const where = { workspace, proposalsRoot: "research/proposals" };
    const proposed = await tools.get("propose_change").execute("c", { ...where, target: "notes/a.md", change: { type: "replace", quote: "beta", prefix: "alpha ", suffix: "", replacement: "gamma" } });
    assert.equal(proposed.details.status, "pending");
    assert.equal(readFileSync(join(workspace, "notes/a.md"), "utf8"), "alpha beta\n");
    const listed = await tools.get("proposal_list").execute("c", where);
    assert.equal(listed.details.proposals.length, 1);
    await assert.rejects(
      tools.get("proposal_decide").execute("c", { ...where, proposalId: proposed.details.proposal.id, decision: "accept" }, undefined, undefined, { hasUI: false }),
      /needs a person/,
    );
    const ui = { hasUI: true, ui: { confirm: async () => true } };
    const decided = await tools.get("proposal_decide").execute("c", { ...where, proposalId: proposed.details.proposal.id, decision: "accept" }, undefined, undefined, ui);
    assert.equal(decided.details.status, "accepted");
    assert.equal(readFileSync(join(workspace, "notes/a.md"), "utf8"), "alpha gamma\n");
  } finally { rmSync(workspace, { recursive: true, force: true }); }
});
