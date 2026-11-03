import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import themeProposals from "./theme-proposals.js";
import { listThemeProposals } from "../dist/index.js";

function library() {
  const root = mkdtempSync(join(tmpdir(), "tp-ext-"));
  const put = (dir, id, record) => {
    mkdirSync(join(root, "lib/library", dir), { recursive: true });
    writeFileSync(join(root, "lib/library", dir, `${id}.json`), JSON.stringify({ recordVersion: "library-record.v1", id, provenance: { importId: "I-1", origin: "import:I-1@1" }, ...record }));
  };
  mkdirSync(join(root, "lib"), { recursive: true });
  writeFileSync(join(root, "lib/library.json"), JSON.stringify({ id: "thesis", name: "Thesis", createdAt: "2026-10-01T00:00:00.000Z" }));
  put("keywords", "K-0001", { label: "Fatigue" });
  put("sources", "S-0001", { title: "Debonding of scarf joints", workKind: "article", externalIds: [], keywordLabels: ["K-0001"], collectionIds: [] });
  put("versions", "V-0001", { sourceId: "S-0001", versionKind: "publication", title: "Debonding of scarf joints", abstract: "We report the crack growth rate.", relations: [], assetIds: [] });
  return root;
}

test("the tool is deferred-off, only proposes, and records the session's model", async (t) => {
  const root = library();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tools = new Map();
  themeProposals({ registerTool: (tool) => tools.set(tool.name, tool) });
  const tool = tools.get("taxonomy_propose_themes");
  assert.equal(tool.defaultActive, false);
  assert.equal(tool.annotations.destructiveHint, false);
  const ctx = { model: { id: "claude-haiku-5-5" }, cwd: root };
  const proposal = {
    name: "Crack growth",
    definition: "Growth of cracks.",
    includes: ["Fatigue"],
    rationale: "The abstract reports it.",
    evidence: [{ ref: "thesis:S-0001", field: "abstract", quote: "crack growth rate" }],
  };
  const out = await tool.execute("c", { libraryRoot: "lib", proposals: [proposal] }, undefined, undefined, ctx);
  assert.equal(out.details.recorded.length, 1);
  const [saved] = listThemeProposals(join(root, "lib"));
  assert.equal(saved.model, "claude-haiku-5-5");
  assert.equal(saved.state, "pending");
  const none = await tool.execute("c", { libraryRoot: "lib", proposals: [] }, undefined, undefined, ctx);
  assert.equal(none.details.abstained, true);
  await assert.rejects(tool.execute("c", { libraryRoot: "lib", proposals: [proposal] }, undefined, undefined, { cwd: root }), /does not know which model/);
});
