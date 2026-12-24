import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import noteTags from "./note-tags.js";
import { suggestedTags } from "../dist/index.js";

test("note_suggest_tags suggests and never writes the note; what the note has or a person rejected is refused", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "nt-ext-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = layoutPath(root, "notes", "coupons.md");
  mkdirSync(layoutPath(root, "notes"), { recursive: true });
  const text = '---\nid: R-0000abcd\ntags: ["fatigue"]\n---\n# Coupons\n\nThe second batch.\n';
  writeFileSync(file, text);
  let tool;
  noteTags({ registerTool: (one) => { tool = one; } });
  assert.equal(tool.defaultActive, false);
  const ctx = { model: { id: "claude-haiku-5-5" }, cwd: root };
  const run = (labels) => tool.execute("c", { note: "note:coupons", tags: labels.map((label) => ({ label })) }, undefined, undefined, ctx);
  const { details } = await run(["Fatigue", "second batch"]);
  assert.deepEqual(details.suggested.map(({ label }) => label), ["second batch"]);
  assert.deepEqual(details.refused.map(({ label }) => label), ["Fatigue"]);
  assert.equal(readFileSync(file, "utf8"), text);
  suggestedTags(root).decide(details.suggested[0].id, "rejected", "human:owner", "2026-12-24T10:00:00.000Z");
  assert.equal((await run(["second batch"])).details.suggested.length, 0);
  await assert.rejects(tool.execute("c", { note: "note:../x", tags: [{ label: "a" }] }, undefined, undefined, ctx), /not a note of this project/);
});
