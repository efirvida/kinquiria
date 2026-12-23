import assert from "node:assert/strict";
import { test } from "node:test";
import {
  askThemes,
  pickerEntries,
  proposalDraft,
  type ThemeProposalView,
} from "../src/renderer/views/library/taxonomy.ts";

const proposal = (overrides: Partial<ThemeProposalView> = {}): ThemeProposalView => ({
  id: "TP-1",
  libraryId: "thesis",
  name: "Adhesive joints",
  definition: "Bonded joints between structural parts.",
  includes: ["bonded joint", "adhesive"],
  excludes: ["weld"],
  rationale: "Many sources print these words.",
  evidence: [
    { ref: "thesis:a", field: "abstract", quote: "bonded joints fail" },
    { ref: "thesis:b", field: "title", quote: "adhesive layers" },
  ],
  model: "claude-haiku-5-5",
  ts: "2026-10-31T09:30:00Z",
  state: "pending",
  ...overrides,
});

test("the editor starts from the proposal; a variant of a preferred term is picked as the term", () => {
  const groups = [
    {
      normalForm: "bonded joint",
      forms: ["bonded joint", "adhesive joint"],
      concept: { id: "C1" },
    },
    { normalForm: "adhesive", forms: ["adhesive"] },
  ] as never;
  assert.deepEqual(
    pickerEntries(["adhesive joint", "bonded joint", "adhesive", "unknown"], groups),
    ["C1", "adhesive", "unknown"],
  );
  assert.deepEqual(proposalDraft(proposal({ parentThemeId: "T2" }), groups), {
    label: "Adhesive joints",
    parentId: "T2",
    definition: "Bonded joints between structural parts.",
    includes: ["C1", "adhesive"],
    excludes: ["weld"],
  });
});

test("askThemes returns the task, or the refusal in words with where to connect a model", async () => {
  assert.deepEqual(
    await askThemes(async () => ({ taskId: "S1", keywordCount: 9, sampleCount: 4 }), {
      libraryId: "thesis",
    }),
    { state: "started", taskId: "S1" },
  );
  const refused = Object.assign(new Error("agent_unavailable: No agent is connected"), {
    code: "agent_unavailable",
  });
  const outcome = await askThemes(async () => {
    throw refused;
  }, {});
  assert.equal(outcome.state, "unavailable");
  assert.match(
    outcome.state === "unavailable" ? outcome.reason : "",
    /No agent is connected\. Connect a model in Settings › Models\./,
  );
  const other = Object.assign(new Error("read_only_library: This library is read-only"), {
    code: "read_only_library",
  });
  assert.deepEqual(
    await askThemes(
      async () => {
        throw other;
      },
      { libraryId: "thesis" },
    ),
    { state: "failed", reason: "This library is read-only" },
  );
});
