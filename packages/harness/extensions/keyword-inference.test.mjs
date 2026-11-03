import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import keywordInference from "./keyword-inference.js";
import { listInferredProposals, listVocabularyProposals } from "../dist/index.js";

function host() {
  const tools = new Map();
  return { pi: { registerTool: (tool) => tools.set(tool.name, tool) }, tools };
}

function library() {
  const root = mkdtempSync(join(tmpdir(), "ki-ext-"));
  const put = (dir, id, record) => {
    mkdirSync(join(root, "lib/library", dir), { recursive: true });
    writeFileSync(join(root, "lib/library", dir, `${id}.json`), JSON.stringify({ recordVersion: "library-record.v1", id, provenance: { importId: "I-1", origin: "import:I-1@1" }, ...record }));
  };
  mkdirSync(join(root, "lib"), { recursive: true });
  writeFileSync(join(root, "lib/library.json"), JSON.stringify({ id: "thesis", name: "Thesis", createdAt: "2026-10-01T00:00:00.000Z" }));
  put("keywords", "K-0001", { label: "FEM" });
  put("keywords", "K-0002", { label: "finite element method" });
  put("sources", "S-0001", { title: "Debonding of scarf joints", workKind: "article", externalIds: [], keywordLabels: ["K-0001"], collectionIds: [] });
  put("versions", "V-0001", { sourceId: "S-0001", versionKind: "publication", title: "Debonding of scarf joints", abstract: "We report the crack growth rate.", relations: [], assetIds: [] });
  put("sources", "S-0002", { title: "Wind", workKind: "article", externalIds: [], keywordLabels: ["K-0002"], collectionIds: [] });
  put("versions", "V-0002", { sourceId: "S-0002", versionKind: "publication", title: "Wind", relations: [], assetIds: [] });
  return root;
}

test("both tools are deferred-off, only propose, and record the session's model", async (t) => {
  const root = library();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { pi, tools } = host();
  keywordInference(pi);
  const ctx = { model: { id: "claude-haiku-5-5" }, cwd: root };
  for (const name of ["keywords_infer_from_metadata", "keywords_propose_groupings"]) {
    const tool = tools.get(name);
    assert.equal(tool.defaultActive, false);
    assert.equal(tool.annotations.destructiveHint, false);
    assert.ok(!("model" in tool.parameters.properties));
  }
  const inferred = await tools.get("keywords_infer_from_metadata").execute("c", {
    workspace: root, libraryRoot: "lib",
    items: [{ ref: "thesis:S-0001", keywords: [{ label: "Crack growth", field: "abstract", quote: "crack growth rate" }] }, { ref: "thesis:S-0002", keywords: [] }],
  }, undefined, undefined, ctx);
  assert.equal(inferred.details.recorded.length, 1);
  assert.deepEqual(inferred.details.abstained, ["thesis:S-0002"]);
  assert.equal(listInferredProposals(join(root, "lib"))[0].model, "claude-haiku-5-5");
  const grouped = await tools.get("keywords_propose_groupings").execute("c", {
    workspace: root, libraryRoot: "lib",
    groups: [{ preferredLabel: "Finite element method", labels: ["FEM", "finite element method"], evidence: "FEM abbreviates it.", packet: "titles only", probes: [{ shownFirst: "FEM", outcome: "same_concept" }, { shownFirst: "finite element method", outcome: "same_concept" }] }],
  }, undefined, undefined, ctx);
  assert.equal(grouped.details.recorded.length, 1);
  assert.equal(listVocabularyProposals(join(root, "lib"))[0].origin, "agent");
});
