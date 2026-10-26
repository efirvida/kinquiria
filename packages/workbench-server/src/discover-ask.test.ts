import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAskPrompt } from "./discover-ask.js";

test("Ask prompt declares workspace, options, lazy capabilities and the person-only import rule", () => {
  const prompt = buildAskPrompt("/tmp/research-project", {
    question: "Which fatigue models?",
    yearFrom: 2015,
    yearTo: 2024,
    providers: ["openalex", "crossref"],
    concepts: true,
  });
  for (const text of [
    "/tmp/research-project",
    "workspace",
    "Which fatigue models?",
    "2015",
    "2024",
    "openalex",
    "crossref",
    "concepts",
    "capability_describe",
    "discover_run",
    "discover_get",
    "discover_judge",
    "discover_status",
    "discover_import",
    "discover_expand",
    "next turn",
    "25",
    "titles_only",
    "Never import",
    "person's action",
    "proposals",
    "AND",
    "OR",
    "NOT",
    "title:",
    "abstract:",
  ])
    assert.ok(prompt.includes(text), text);
});
