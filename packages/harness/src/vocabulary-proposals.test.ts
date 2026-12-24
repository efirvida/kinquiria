import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listConcepts } from "./vocabulary.js";
import {
  acceptProposal,
  blockedBy,
  type KeywordGroupInput,
  listVocabularyProposals,
  proposeFromKeywordGroups,
  proposeSameConcept,
  rejectProposal,
  splitProposal,
  withdrawProposal,
} from "./vocabulary-proposals.js";

const ts = "2026-01-01T00:00:00Z";
const by = "human:ada";
function fixture(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), "vocabulary-proposals-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const group = (
  normalForm: string,
  label = normalForm,
  sourceCount = 3,
  sources?: string[],
): KeywordGroupInput => ({
  normalForm,
  sourceCount,
  labels: [{ label, sourceCount }],
  ...(sources === undefined ? {} : { sources }),
});
const base = {
  forms: ["fem", "finite element method"],
  preferredLabel: "finite element method",
  origin: "acronym" as const,
  evidence: "FEM spells the initials of finite element method.",
  proposedBy: "procedure:acronym",
  ts,
};

test("a proposal is appended to a plain file with its origin, and nothing is bound by proposing", async (t) => {
  const root = fixture(t);
  assert.deepEqual(listVocabularyProposals(root), []);
  const outcome = await proposeSameConcept(root, base);
  assert.equal(outcome.created, true);
  const [proposal] = listVocabularyProposals(root);
  assert.equal(proposal?.id, outcome.proposalId);
  assert.equal(proposal?.state, "pending");
  assert.equal(proposal?.origin, "acronym");
  assert.deepEqual(proposal?.forms, ["fem", "finite element method"]);
  assert.deepEqual(listConcepts(root), []);
  assert.match(
    readFileSync(join(root, "vocabulary/proposals.jsonl"), "utf8"),
    /proposal\.proposed/,
  );
});

test("proposing the same set of forms again is the same proposal, in any order", async (t) => {
  const root = fixture(t);
  const first = await proposeSameConcept(root, base);
  const again = await proposeSameConcept(root, { ...base, forms: [...base.forms].reverse() });
  assert.equal(again.created, false);
  assert.equal(again.proposalId, first.proposalId);
  assert.equal(listVocabularyProposals(root).length, 1);
});

test("a proposal needs two forms, an origin from the list, evidence and a proposer", async (t) => {
  const root = fixture(t);
  await assert.rejects(
    proposeSameConcept(root, { ...base, forms: ["fem", "fem"] }),
    /at least two/,
  );
  await assert.rejects(proposeSameConcept(root, { ...base, origin: "guess" as never }), /origin/);
  await assert.rejects(proposeSameConcept(root, { ...base, evidence: " " }), /evidence/);
  await assert.rejects(proposeSameConcept(root, { ...base, proposedBy: "" }), /proposedBy/);
  await assert.rejects(proposeSameConcept(root, { ...base, origin: "agent" }), /model/);
});

test("accepting is a person's act: it binds the forms in the concept store and records who", async (t) => {
  const root = fixture(t);
  const { proposalId } = await proposeSameConcept(root, base);
  await assert.rejects(acceptProposal(root, { proposalId, approvedBy: " ", ts }), /approvedBy/);
  const outcome = await acceptProposal(root, { proposalId, approvedBy: by, ts });
  const [concept] = listConcepts(root);
  assert.equal(concept?.id, outcome.conceptId);
  assert.equal(concept?.preferredLabel, "finite element method");
  assert.deepEqual(concept?.forms, ["fem", "finite element method"]);
  assert.equal(concept?.history[0]?.approvedBy, by);
  const [proposal] = listVocabularyProposals(root);
  assert.equal(proposal?.state, "accepted");
  assert.equal(proposal?.decidedBy, by);
  assert.equal(proposal?.conceptId, concept?.id);
  await assert.rejects(
    acceptProposal(root, { proposalId, approvedBy: by, ts }),
    /already accepted/,
  );
});

test("the person may correct the preferred label when accepting", async (t) => {
  const root = fixture(t);
  const { proposalId } = await proposeSameConcept(root, base);
  await acceptProposal(root, { proposalId, preferredLabel: "FEM", approvedBy: by, ts });
  assert.equal(listConcepts(root)[0]?.preferredLabel, "FEM");
});

test("accepting forms that belong to two concepts is refused and nothing is written", async (t) => {
  const root = fixture(t);
  const { bindForms } = await import("./vocabulary.js");
  await bindForms(root, { preferredLabel: "A", forms: ["fem", "a2"], approvedBy: by, ts });
  await bindForms(root, {
    preferredLabel: "B",
    forms: ["finite element method", "b2"],
    approvedBy: by,
    ts,
  });
  const { proposalId } = await proposeSameConcept(root, base);
  await assert.rejects(
    acceptProposal(root, { proposalId, approvedBy: by, ts }),
    /several concepts/,
  );
  assert.equal(listVocabularyProposals(root)[0]?.state, "pending");
  const blocked = blockedBy(defined(listVocabularyProposals(root)[0]), listConcepts(root));
  assert.equal(blocked?.form, "fem");
  assert.equal(blocked?.conceptLabel, "A");
});

test("forms that touch one concept are not blocked: accepting extends it", async (t) => {
  const root = fixture(t);
  const { bindForms } = await import("./vocabulary.js");
  await bindForms(root, { preferredLabel: "A", forms: ["fem", "a2"], approvedBy: by, ts });
  const { proposalId } = await proposeSameConcept(root, base);
  assert.equal(blockedBy(defined(listVocabularyProposals(root)[0]), listConcepts(root)), undefined);
  await acceptProposal(root, { proposalId, approvedBy: by, ts });
  assert.deepEqual(listConcepts(root)[0]?.forms, ["a2", "fem", "finite element method"]);
});

test("a rejected proposal keeps its reason and is never proposed again", async (t) => {
  const root = fixture(t);
  const { proposalId } = await proposeSameConcept(root, base);
  await rejectProposal(root, { proposalId, reason: "Different fields", approvedBy: by, ts });
  const [proposal] = listVocabularyProposals(root);
  assert.equal(proposal?.state, "rejected");
  assert.equal(proposal?.reason, "Different fields");
  const again = await proposeSameConcept(root, base);
  assert.equal(again.created, false);
  assert.equal(again.proposalId, proposalId);
  assert.equal(listVocabularyProposals(root).length, 1);
  assert.equal(listVocabularyProposals(root)[0]?.state, "rejected");
  await assert.rejects(
    rejectProposal(root, { proposalId, approvedBy: by, ts }),
    /already rejected/,
  );
});

test("splitting records that the person keeps the labels apart, and why", async (t) => {
  const root = fixture(t);
  const { proposalId } = await proposeSameConcept(root, base);
  await splitProposal(root, { proposalId, reason: "Two things", approvedBy: by, ts });
  const [proposal] = listVocabularyProposals(root);
  assert.equal(proposal?.state, "split");
  assert.equal(proposal?.reason, "Two things");
  assert.deepEqual(listConcepts(root), []);
});

test("a proposal made moot is withdrawn by the procedure, not decided", async (t) => {
  const root = fixture(t);
  const { proposalId } = await proposeSameConcept(root, base);
  await withdrawProposal(root, {
    proposalId,
    reason: "Both forms are already one concept",
    by: "procedure:acronym",
    ts,
  });
  assert.equal(listVocabularyProposals(root)[0]?.state, "withdrawn");
  assert.equal(listVocabularyProposals(root)[0]?.decidedBy, "procedure:acronym");
});

test("the log is append-only: every event is a line and history is not rewritten", async (t) => {
  const root = fixture(t);
  const { proposalId } = await proposeSameConcept(root, base);
  await rejectProposal(root, { proposalId, approvedBy: by, ts });
  const lines = readFileSync(join(root, "vocabulary/proposals.jsonl"), "utf8").trim().split("\n");
  assert.deepEqual(
    lines.map((line) => (JSON.parse(line) as { type: string }).type),
    ["proposal.proposed", "proposal.rejected"],
  );
});

test("an unknown proposal cannot be decided", async (t) => {
  const root = fixture(t);
  await assert.rejects(
    rejectProposal(root, { proposalId: "P-0009", approvedBy: by, ts }),
    /does not exist/,
  );
});

// --- the deterministic generator ---

test("an acronym is paired with the expansion whose initials it spells", () => {
  const found = proposeFromKeywordGroups([
    group("fem", "FEM", 17),
    group("finite element method", "finite element method", 6),
    group("wind turbine", "wind turbine", 9),
  ]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0]?.forms, ["fem", "finite element method"]);
  assert.equal(found[0]?.origin, "acronym");
  assert.equal(found[0]?.preferredLabel, "finite element method");
  assert.match(found[0]?.evidence ?? "", /initials/);
  assert.deepEqual(found[0]?.sourceCounts, [17, 6]);
});

test("an acronym only matches when every initial matches, and short common words are not acronyms", () => {
  assert.deepEqual(proposeFromKeywordGroups([group("fea"), group("finite element method")]), []);
  assert.deepEqual(proposeFromKeywordGroups([group("for"), group("flow of rain")]), []);
  assert.deepEqual(proposeFromKeywordGroups([group("ab"), group("alpha beta")]), []);
  assert.equal(
    proposeFromKeywordGroups([group("fea"), group("finite element analysis")]).length,
    1,
  );
});

test("a stop word between the words of the expansion does not break the acronym", () => {
  const found = proposeFromKeywordGroups([
    group("cfd"),
    group("computational fluid dynamics"),
    group("hmm"),
    group("hidden markov model"),
  ]);
  assert.deepEqual(found.map((p) => p.forms).sort(), [
    ["cfd", "computational fluid dynamics"],
    ["hidden markov model", "hmm"],
  ]);
  const withOf = proposeFromKeywordGroups([
    group("rul"),
    group("remaining useful life"),
    group("sof"),
    group("state of function"),
  ]);
  assert.equal(withOf.length, 2);
});

test("spelling variants are one edit apart on one word, and short words are left alone", () => {
  const found = proposeFromKeywordGroups([
    group("glass fibre"),
    group("glass fiber"),
    group("cat"),
    group("bat"),
  ]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0]?.forms, ["glass fiber", "glass fibre"]);
  assert.equal(found[0]?.origin, "normal-form-variant");
});

test("the same words in another order are a proposal, but not for one word or for numbers", () => {
  const found = proposeFromKeywordGroups([
    group("cohesive zone model"),
    group("zone cohesive model"),
    group("fatigue"),
    group("iea 15 mw"),
    group("15 iea mw"),
  ]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0]?.forms, ["cohesive zone model", "zone cohesive model"]);
  assert.equal(found[0]?.origin, "similarity");
  assert.equal(found[0]?.procedure, "same words in another order");
});

test("a long word that differs by one or two letters is a proposal; short words and numbers are left alone", () => {
  const found = proposeFromKeywordGroups([
    group("mixed mode delamination"),
    group("mixed mode delamenation"),
    group("bonded joint stiffness"),
    group("bonded joint stifnesz"),
    group("fatigue life"),
    group("fatigua life"),
    group("fracture life"),
    group("modal 12345678"),
    group("modal 12345679"),
  ]);
  assert.deepEqual(
    found.map((p) => p.forms),
    [
      ["bonded joint stiffness", "bonded joint stifnesz"],
      ["mixed mode delamenation", "mixed mode delamination"],
    ],
  );
  assert.ok(found.every((p) => p.origin === "normal-form-variant"));
  assert.equal(found[0]?.procedure, "one long word differs by up to two letters");
});

test("two different words that differ at once are not matched", () => {
  assert.deepEqual(
    proposeFromKeywordGroups([group("stiffness degradation"), group("stifness degradaton")]),
    [],
  );
});

test("a phrase and the same phrase with one extra word are a proposal, but not for numbers", () => {
  const found = proposeFromKeywordGroups([
    group("wind turbine blade"),
    group("turbine blade"),
    group("iea 15 mw"),
    group("iea 10 mw"),
  ]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0]?.forms, ["turbine blade", "wind turbine blade"]);
  assert.equal(found[0]?.origin, "similarity");
});

test("words that look alike and say opposite or other things are never one keyword", () => {
  for (const [one, other] of [
    ["ectothermy", "endothermy"],
    ["interspecific variation", "intraspecific variation"],
    ["invertebrates", "vertebrates"],
    ["asymmetry", "symmetry"],
    ["gas absorption", "gas adsorption"],
    ["hypertension", "hypotension"],
    ["cost maximization", "cost minimization"],
    ["maternal effects", "paternal effects"],
  ] as const)
    assert.deepEqual(proposeFromKeywordGroups([group(one), group(other)]), [], `${one}, ${other}`);
  assert.equal(proposeFromKeywordGroups([group("aesthetics"), group("esthetics")]).length, 1);
});

test("the kinds of a thing are not the thing, and the two endings of one word are", () => {
  const found = proposeFromKeywordGroups([
    group("metabolic rate"),
    group("basal metabolic rate"),
    group("field metabolic rate"),
    group("maximal metabolic rate"),
    group("maximum metabolic rate"),
  ]);
  assert.deepEqual(
    found.map(({ forms }) => forms),
    [["maximal metabolic rate", "maximum metabolic rate"]],
  );
});

test("an abbreviation inside another is kept whole: eDNA and environmental DNA", () => {
  const found = proposeFromKeywordGroups([
    group("edna", "eDNA"),
    group("environmental dna", "environmental DNA"),
    group("data mining", "data mining"),
  ]);
  assert.deepEqual(
    found.map(({ forms }) => forms),
    [["edna", "environmental dna"]],
  );
});

test("a single word group is never matched by dropping a word", () => {
  assert.deepEqual(proposeFromKeywordGroups([group("fatigue"), group("fatigue life")]), []);
});

test("sources in both are counted when the groups know their sources", () => {
  const found = proposeFromKeywordGroups([
    group("fem", "FEM", 3, ["a:1", "a:2", "a:3"]),
    group("finite element method", "finite element method", 2, ["a:3", "a:4"]),
  ]);
  assert.equal(found[0]?.inBoth, 1);
});

test("generating is deterministic: the same groups give the same proposals, sorted", () => {
  const groups = [
    group("finite element method"),
    group("fem"),
    group("glass fibre"),
    group("glass fiber"),
  ];
  assert.deepEqual(
    proposeFromKeywordGroups(groups),
    proposeFromKeywordGroups([...groups].reverse()),
  );
});

// --- a decision model's probes ---

const decided = {
  ...base,
  origin: "agent" as const,
  model: "decision model · selection",
  proposedBy: "agent:decision-model",
};

test("a decision-model proposal keeps its probes, and the verdict follows from them", async (t) => {
  const root = fixture(t);
  const stable = await proposeSameConcept(root, {
    ...decided,
    forms: ["rainflow counting", "rainflow cycle counting"],
    decision: {
      outcome: "same_concept",
      packet: "with abstract",
      probes: [
        { shownFirst: "rainflow counting", outcome: "same_concept" },
        { shownFirst: "rainflow cycle counting", outcome: "same_concept" },
      ],
    },
  });
  const flipped = await proposeSameConcept(root, {
    ...decided,
    forms: ["debonding", "delamination"],
    decision: {
      outcome: "same_concept",
      packet: "titles only",
      probes: [
        { shownFirst: "debonding", outcome: "same_concept" },
        { shownFirst: "delamination", outcome: "different" },
      ],
    },
  });
  const abstained = await proposeSameConcept(root, {
    ...decided,
    forms: ["bond line", "adhesive layer"],
    decision: {
      outcome: "cannot_tell",
      packet: "titles only",
      probes: [
        { shownFirst: "bond line", outcome: "cannot_tell" },
        { shownFirst: "adhesive layer", outcome: "cannot_tell" },
      ],
    },
  });
  const byId = new Map(listVocabularyProposals(root).map((p) => [p.id, p]));
  assert.equal(byId.get(stable.proposalId)?.verdict, undefined);
  assert.equal(byId.get(stable.proposalId)?.decision?.probes.length, 2);
  assert.equal(byId.get(flipped.proposalId)?.verdict, "unstable");
  assert.equal(byId.get(abstained.proposalId)?.verdict, "cannot-tell");
});

test("probes need a decision model, an outcome from the list and at least one order", async (t) => {
  const root = fixture(t);
  const decision = {
    outcome: "same_concept" as const,
    packet: "titles only",
    probes: [{ shownFirst: "fem", outcome: "same_concept" as const }],
  };
  await assert.rejects(proposeSameConcept(root, { ...base, decision }), /agent/);
  await assert.rejects(
    proposeSameConcept(root, { ...decided, decision: { ...decision, probes: [] } }),
    /probe/,
  );
  await assert.rejects(
    proposeSameConcept(root, { ...decided, decision: { ...decision, outcome: "yes" as never } }),
    /outcome/,
  );
});

test("the forms keep the order the proposer gave, with their labels and counts; identity ignores the order", async (t) => {
  const root = fixture(t);
  const first = await proposeSameConcept(root, {
    ...base,
    forms: ["glass fibre", "glass fiber"],
    labels: ["Glass Fibre", "glass fiber"],
    sourceCounts: [12, 4],
  });
  const [proposal] = listVocabularyProposals(root);
  assert.deepEqual(proposal?.forms, ["glass fibre", "glass fiber"]);
  assert.deepEqual(proposal?.labels, ["Glass Fibre", "glass fiber"]);
  assert.deepEqual(proposal?.sourceCounts, [12, 4]);
  const again = await proposeSameConcept(root, { ...base, forms: ["glass fiber", "glass fibre"] });
  assert.equal(again.proposalId, first.proposalId);
});

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}
