import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filterCounts,
  queueStatus,
  summaryParts,
  waitingOf,
} from "../src/renderer/views/library/review-queue.ts";
import {
  askButton,
  askThemes,
  checkedAgainst,
  citationLine,
  parentPhrase,
  pendingThemes,
  pickerEntries,
  proposalDraft,
  proposedOn,
  type ThemeProposalView,
  type ThemeView,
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
const theme = (id: string, label: string, parentId?: string) =>
  ({ id, label, ...(parentId === undefined ? {} : { parentId }) }) as unknown as ThemeView;

test("only pending proposals wait; accepted and rejected stay in history", () => {
  const list = [
    proposal(),
    proposal({ id: "TP-2", state: "accepted" }),
    proposal({ id: "TP-3", state: "rejected" }),
  ];
  assert.deepEqual(
    pendingThemes(list).map((p) => p.id),
    ["TP-1"],
  );
});

test("the parent theme id resolves to its path, or the proposal is top level", () => {
  const themes = [theme("T1", "Loading"), theme("T2", "Spectra", "T1")];
  assert.equal(parentPhrase(proposal(), themes), "top level");
  assert.equal(parentPhrase(proposal({ parentThemeId: "T2" }), themes), "under Loading › Spectra");
  assert.equal(parentPhrase(proposal({ parentThemeId: "T1" }), themes), "under Loading");
  assert.equal(
    parentPhrase(proposal({ parentThemeId: "gone" }), themes),
    "under a theme that no longer exists",
  );
});

test("the row says when it was proposed and how many sources it was checked against", () => {
  assert.equal(proposedOn(proposal()), "proposed 2026-10-31");
  assert.equal(checkedAgainst(proposal()), "checked against: 2 sources");
  assert.equal(
    checkedAgainst(proposal({ evidence: [proposal().evidence[0] as never] })),
    "checked against: 1 source",
  );
  assert.equal(citationLine("Okonkwo 2019", "abstract"), "Okonkwo 2019 · abstract");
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

test("the queue counts proposed themes in every number: chip, All, summary and status", () => {
  const counts = { pending: 10, unstable: 3, cannotTell: 2, blocked: 1 };
  assert.equal(filterCounts([], 2, 3).themes, 3);
  assert.equal(filterCounts([], 2, 3).all, 5);
  assert.equal(waitingOf(counts, 2, 3), 15);
  assert.deepEqual(summaryParts(counts, 2, 3)[0], ["15", "pending"]);
  assert.equal(queueStatus(counts, 2, 3), "15 pending · 3 unstable · 2 cannot tell");
  // Without themes the numbers are those of before.
  assert.equal(waitingOf(counts, 2), 12);
});

test("Ask the agent: a model is needed, it reads, then it says how many proposals wait", () => {
  const idle = askButton({ modelMissing: false, running: false, waiting: 0 });
  assert.deepEqual(
    [idle.label, idle.busy, idle.disabled, idle.note],
    ["Ask the agent to propose themes", false, false, undefined],
  );
  assert.deepEqual(askButton({ modelMissing: false, running: false, waiting: 2 }).note, {
    kind: "waiting",
    count: 2,
  });
  const none = askButton({ modelMissing: true, running: false, waiting: 2 });
  assert.deepEqual(
    [none.disabled, none.title, none.note],
    [
      true,
      "The agent needs a model.",
      { kind: "text", text: "Connect a model in Settings › Models." },
    ],
  );
  const running = askButton({ modelMissing: false, running: true, waiting: 2 });
  assert.deepEqual(
    [running.label, running.busy, running.disabled, running.note],
    [
      "Reading the library…",
      true,
      true,
      { kind: "text", text: "The agent reads the keywords and a sample of the sources." },
    ],
  );
  assert.equal(
    askButton({ modelMissing: false, running: false, waiting: 0, readOnly: "Read-only." }).disabled,
    true,
  );
});

test("askThemes returns the task, or the refusal in words with where to connect a model", async () => {
  assert.deepEqual(
    await askThemes(async () => ({ taskId: "S1", keywordCount: 9, sampleCount: 4 }), "thesis"),
    { state: "started", taskId: "S1" },
  );
  const refused = Object.assign(new Error("agent_unavailable: No agent is connected"), {
    code: "agent_unavailable",
  });
  const outcome = await askThemes(async () => {
    throw refused;
  }, undefined);
  assert.equal(outcome.state, "unavailable");
  assert.match(
    outcome.state === "unavailable" ? outcome.reason : "",
    /No agent is connected\. Connect a model in Settings › Models\./,
  );
  const other = Object.assign(new Error("read_only_library: This library is read-only"), {
    code: "read_only_library",
  });
  assert.deepEqual(
    await askThemes(async () => {
      throw other;
    }, "thesis"),
    { state: "failed", reason: "This library is read-only" },
  );
});
