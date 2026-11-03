import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import keywordVariants from "./keyword-variants.js";
import { listConcepts, listVocabularyProposals } from "../dist/index.js";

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

function library() {
  const root = mkdtempSync(join(tmpdir(), "kv-ext-"));
  const put = (dir, id, record) => {
    mkdirSync(join(root, "lib/library", dir), { recursive: true });
    writeFileSync(join(root, "lib/library", dir, `${id}.json`), JSON.stringify({ recordVersion: "library-record.v1", id, provenance: { importId: "I-1", origin: "import:I-1@1" }, ...record }));
  };
  mkdirSync(join(root, "lib"), { recursive: true });
  writeFileSync(join(root, "lib/library.json"), JSON.stringify({ id: "thesis", name: "Thesis", createdAt: "2026-10-01T00:00:00.000Z" }));
  put("keywords", "K-0001", { label: "Debonding" });
  put("keywords", "K-0002", { label: "Delamination" });
  for (const n of [1, 2]) {
    put("sources", `S-000${n}`, { title: `Paper ${n}`, workKind: "article", externalIds: [], keywordLabels: n === 1 ? ["K-0001", "K-0002"] : ["K-0002"], collectionIds: [] });
    put("versions", `V-000${n}`, { sourceId: `S-000${n}`, versionKind: "publication", title: `Paper ${n}`, relations: [], assetIds: [] });
  }
  return root;
}

const args = { labels: ["Debonding", "Delamination"], evidence: "Both name interface separation.", packet: "titles only" };

test("keywords_propose_variants only proposes: deferred-off, writes one agent proposal under the session's model", async (t) => {
  const root = library();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { pi, tools } = host();
  keywordVariants(pi);
  const tool = tools.get("keywords_propose_variants");
  assert.ok(tool);
  assert.equal(tool.defaultActive, false);
  assert.equal(tool.annotations.readOnlyHint, false);
  assert.equal(tool.annotations.destructiveHint, false);
  assert.ok(!("model" in tool.parameters.properties), "the model is the session's, not the agent's claim");
  const ctx = { model: { id: "claude-haiku-5-5" }, cwd: root };
  const first = await tool.execute("c", { ...args, workspace: root, libraryRoot: "lib" }, undefined, undefined, ctx);
  assert.equal(first.details.created, true);
  const again = await tool.execute("c", { ...args, labels: ["delamination", "debonding"], workspace: root, libraryRoot: "lib" }, undefined, undefined, ctx);
  assert.deepEqual(again.details, { proposalId: first.details.proposalId, created: false });
  const proposals = listVocabularyProposals(join(root, "lib"));
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].origin, "agent");
  assert.equal(proposals[0].model, "claude-haiku-5-5");
  assert.equal(proposals[0].state, "pending");
  assert.deepEqual(listConcepts(join(root, "lib")), []);
  await assert.rejects(tool.execute("c", { ...args, workspace: root, libraryRoot: "lib" }, undefined, undefined, { cwd: root }), /model/);
});

test("it is listed under lit, and describing it exposes only that tool", async () => {
  const { pi, tools } = host();
  keywordVariants(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("c", { namespace: "lit" });
  assert.ok(found.details.capabilities.map((c) => c.capability).includes("lit.propose_keyword_variants"));
  await tools.get("capability_describe").execute("c", { capability: "lit.propose_keyword_variants" });
  assert.ok(pi.getActiveTools().includes("keywords_propose_variants"));
});
