import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fieldsPhrase,
  filterCounts,
  type InferredView,
  inferredGroups,
  originTag,
  PAGE,
  type ProposalView,
  pendingOf,
  queueStatus,
  reconcileSelection,
  ruleLines,
  sourcesPhrase,
  stability,
  summaryParts,
} from "../src/renderer/views/library/review-queue.ts";

const proposal = (overrides: Partial<ProposalView> = {}): ProposalView => ({
  id: "P-0001",
  kind: "same-concept",
  forms: ["fem", "finite element method"],
  labels: ["FEM", "finite element method"],
  sourceCounts: [17, 6],
  preferredLabel: "finite element method",
  origin: "acronym",
  evidence: "“FEM” spells the initials of “finite element method”",
  proposedBy: "procedure:keyword-groups",
  ts: "2026-10-28T10:00:00Z",
  state: "pending",
  examples: [],
  rules: [
    { form: "fem", label: "FEM" },
    { form: "finite element method", label: "finite element method" },
  ],
  ...overrides,
});

test("only pending proposals are in the queue; decided ones stay in history", () => {
  const list = [
    proposal(),
    proposal({ id: "P-2", state: "rejected" }),
    proposal({ id: "P-3", state: "withdrawn" }),
  ];
  assert.deepEqual(
    pendingOf(list).map((p) => p.id),
    ["P-0001"],
  );
});

test("the seven filters count the pending proposals they would show", () => {
  const list = [
    proposal(),
    proposal({ id: "P-2", verdict: "unstable", origin: "agent", model: "Sonnet 5.5" }),
    proposal({ id: "P-3", verdict: "cannot-tell", origin: "agent", model: "Sonnet 5.5" }),
    proposal({ id: "P-4", state: "accepted" }),
  ];
  assert.deepEqual(filterCounts(pendingOf(list)), {
    all: 3,
    "same-concept": 3,
    inferred: 0,
    imports: 0,
    themes: 0,
    unstable: 1,
    "cannot-tell": 1,
  });
});

test("the summary names pending, unstable, cannot tell and blocked", () => {
  assert.deepEqual(summaryParts({ pending: 14, unstable: 3, cannotTell: 2, blocked: 1 }), [
    ["14", "pending"],
    ["3", "unstable"],
    ["2", "cannot tell"],
    ["1", "blocked by rule"],
  ]);
});

test("sources are phrased as the mockup does", () => {
  assert.equal(
    sourcesPhrase(proposal({ inBoth: 4, sourceCounts: [11, 14] })),
    "11 and 14 sources, 4 in both",
  );
  assert.equal(
    sourcesPhrase(proposal({ inBoth: 0, sourceCounts: [12, 4] })),
    "12 and 4 sources, none in both",
  );
  assert.equal(
    sourcesPhrase(proposal({ sourceCounts: [1, 1], inBoth: 1 })),
    "1 and 1 sources, 1 in both",
  );
  assert.equal(sourcesPhrase(proposal({ sourceCounts: [], inBoth: undefined })), undefined);
});

test("the origin is always named, and a model proposal names its model", () => {
  assert.deepEqual(originTag(proposal()), { text: "acronym", agent: false });
  assert.deepEqual(originTag(proposal({ origin: "normal-form-variant" })), {
    text: "spelling variant",
    agent: false,
  });
  assert.deepEqual(originTag(proposal({ origin: "similarity" })), {
    text: "similar words",
    agent: false,
  });
  assert.deepEqual(originTag(proposal({ origin: "note-tag" })), { text: "note tag", agent: false });
  assert.deepEqual(originTag(proposal({ origin: "agent", model: "Sonnet 5.5" })), {
    text: "agent · Sonnet 5.5",
    agent: true,
  });
});

test("the rules say what accepting does to each form", () => {
  const lines = ruleLines(
    proposal({
      rules: [
        { form: "debonding", label: "debonding" },
        {
          form: "delamination",
          label: "delamination",
          conceptId: "C-0001",
          conceptLabel: "delamination",
        },
      ],
    }),
  );
  assert.deepEqual(lines, [
    { text: "‘debonding’ is not bound to any concept." },
    {
      text: "‘delamination’ is bound to ",
      concept: { id: "C-0001", label: "delamination" },
      after: " only; accepting binds ‘debonding’ to it as well.",
    },
  ]);
});

test("without a selection the dock opens on the proposal that most needs a person", () => {
  const list = [
    proposal({ id: "P-1" }),
    proposal({ id: "P-2", verdict: "cannot-tell" }),
    proposal({ id: "P-3", verdict: "unstable" }),
  ];
  assert.equal(reconcileSelection(undefined, list), "P-3");
  assert.equal(reconcileSelection("P-1", list), "P-1");
  assert.equal(reconcileSelection(undefined, list.slice(0, 2)), "P-2");
});

test("the selection falls to the first pending proposal when its own is decided", () => {
  const list = [proposal({ id: "P-1" }), proposal({ id: "P-2" })];
  assert.equal(reconcileSelection("P-2", list), "P-2");
  assert.equal(reconcileSelection("P-9", list), "P-1");
  assert.equal(reconcileSelection(undefined, list), "P-1");
  assert.equal(reconcileSelection("P-1", []), undefined);
});

test("the list shows a page and then asks for more", () => {
  assert.equal(PAGE, 7);
});

test("the status bar item names the pending proposals", () => {
  assert.deepEqual(
    queueStatus({ pending: 14, unstable: 3, cannotTell: 2, blocked: 1 }),
    "14 pending · 3 unstable · 2 cannot tell",
  );
  assert.deepEqual(
    queueStatus({ pending: 0, unstable: 0, cannotTell: 0, blocked: 0 }),
    "0 pending · 0 unstable · 0 cannot tell",
  );
});

const decision = (
  outcomes: ("same_concept" | "different" | "cannot_tell")[],
  packet = "titles only",
) => ({
  outcome: outcomes[0] ?? "same_concept",
  packet,
  probes: outcomes.map((outcome, at) => ({
    shownFirst: at === 0 ? "debonding" : "delamination",
    outcome,
  })),
});

test("a decision model's proposal is named as such, its stability is read from the probes", () => {
  const stable = proposal({
    origin: "agent",
    model: "Sonnet 5.5",
    decision: decision(["same_concept", "same_concept"]),
  });
  assert.deepEqual(originTag(stable), { text: "decision model · selection", agent: true });
  assert.deepEqual(stability(stable), { stable: true, orders: 2, outcomes: ["same_concept"] });
  const flipped = proposal({
    origin: "agent",
    model: "Sonnet 5.5",
    decision: decision(["same_concept", "different"]),
  });
  assert.deepEqual(stability(flipped), {
    stable: false,
    orders: 2,
    outcomes: ["same_concept", "different"],
  });
  assert.equal(stability(proposal()), undefined);
});

const inferred = (overrides: Partial<InferredView> = {}): InferredView => ({
  id: "KI-0001",
  libraryId: "thesis",
  label: "Stiffness degradation",
  normalForm: "stiffness degradation",
  ref: "thesis:S-0001",
  field: "abstract",
  quote: "joint compliance grows",
  model: "claude-haiku-5-5",
  ts: "2026-10-31T10:00:00Z",
  state: "pending",
  ...overrides,
});

test("inferred proposals are grouped per keyword and library, pending only, because a decision takes the keyword", () => {
  const groups = inferredGroups([
    inferred(),
    inferred({ id: "KI-0002", ref: "thesis:S-0002", field: "title" }),
    inferred({ id: "KI-0003", libraryId: "lab" }),
    inferred({ id: "KI-0004", normalForm: "old", label: "Old", state: "rejected" }),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.libraryId, g.normalForm, g.grounds.length]),
    [
      ["thesis", "stiffness degradation", 2],
      ["lab", "stiffness degradation", 1],
    ],
  );
  assert.equal(fieldsPhrase(groups[0] as (typeof groups)[number]), "abstract and title");
});

test("the inferred count joins All and the pending total, and leaves the pair filters alone", () => {
  assert.equal(filterCounts([], 2).all, 2);
  assert.equal(filterCounts([], 2).inferred, 2);
  assert.equal(filterCounts([], 2)["same-concept"], 0);
  assert.equal(
    summaryParts({ pending: 10, unstable: 1, cannotTell: 1, blocked: 1 } as never, 2)[0]?.[0],
    "12",
  );
});
