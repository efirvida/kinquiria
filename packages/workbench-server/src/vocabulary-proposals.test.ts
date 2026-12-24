import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { proposeSameConcept } from "@kinquiria/harness";
import { errorOf, type Harness, importBibliography, NOW, withHarness } from "./test-support.js";

/** Sources in the thesis library: FEM and its expansion, a spelling variant, and an unrelated group. */
async function seed({ call, fixture }: Harness): Promise<void> {
  const entries: [string, string][] = [
    ["FEM", "a1"],
    ["FEM; wind turbine", "a2"],
    ["finite element method", "a3"],
    ["Finite element method; FEM", "a4"],
    ["glass fibre", "a5"],
    ["glass fiber", "a6"],
    ["rainflow counting", "a7"],
  ];
  const bibtex = entries
    .map(
      ([keywords, key], i) =>
        `@article{${key},\n  title={Seed ${i + 1}},\n  author={Researcher, Example},\n  year={202${i}},\n  doi={10.5555/proposals.${i + 1}},\n  keywords={${keywords.replace(/; /g, ", ")}}\n}`,
    )
    .join("\n\n");
  writeFileSync(join(fixture.projectDir, "proposals.bib"), bibtex);
  await importBibliography(call, "proposals.bib", "thesis");
}

test("generating finds the acronym and the spelling variant in the path's keyword groups and binds nothing", () =>
  withHarness(async (h) => {
    await seed(h);
    assert.deepEqual((await h.call("vocabulary.proposals.list", {})).proposals, []);
    const generated = await h.call("vocabulary.proposals.generate", {});
    assert.equal(generated.proposed, 2);
    assert.ok(h.events.some((e) => e.event === "vocabulary.proposals.changed"));
    const { proposals, counts } = await h.call("vocabulary.proposals.list", { state: "pending" });
    assert.equal(counts.pending, 2);
    const fem = proposals.find((p) => p.origin === "acronym");
    assert.deepEqual(fem?.forms, ["fem", "finite element method"]);
    assert.deepEqual(fem?.labels, ["FEM", "finite element method"]);
    assert.deepEqual(fem?.sourceCounts, [3, 2]);
    assert.equal(fem?.inBoth, 1);
    assert.equal(fem?.preferredLabel, "finite element method");
    assert.match(fem?.proposedBy ?? "", /^procedure:/);
    assert.ok((fem?.examples.length ?? 0) > 0 && (fem?.examples.length ?? 0) <= 3);
    assert.equal(
      fem?.rules.every((rule) => rule.conceptId === undefined),
      true,
    );
    assert.deepEqual((await h.call("vocabulary.concepts.list", {})).concepts, []);
  }));

test("generating twice does not propose again, and a rejected pair never comes back", () =>
  withHarness(async (h) => {
    await seed(h);
    await h.call("vocabulary.proposals.generate", {});
    const again = await h.call("vocabulary.proposals.generate", {});
    assert.equal(again.proposed, 0);
    assert.equal(again.known, 2);
    const variant = (await h.call("vocabulary.proposals.list", {})).proposals.find(
      (p) => p.origin === "normal-form-variant",
    );
    await h.call("vocabulary.proposal.reject", {
      proposalId: variant?.id ?? "",
      reason: "Different glass",
    });
    await h.call("vocabulary.proposals.generate", {});
    const all = (await h.call("vocabulary.proposals.list", {})).proposals;
    assert.equal(all.length, 2);
    const rejected = all.find((p) => p.id === variant?.id);
    assert.equal(rejected?.state, "rejected");
    assert.equal(rejected?.reason, "Different glass");
    assert.match(rejected?.decidedBy ?? "", /^human:/);
  }));

test("a suggestion of the spelling that the rule no longer makes is taken back; one of a person stays", () =>
  withHarness(async (h) => {
    await seed(h);
    const root = h.fixture.thesisRoot;
    for (const [forms, proposedBy, origin] of [
      [["ectothermy", "endothermy"], "procedure:keyword-groups", "normal-form-variant"],
      [["heat", "warmth"], "human:ada", "similarity"],
    ] as const)
      await proposeSameConcept(root, {
        forms: [...forms],
        preferredLabel: forms[0],
        evidence: "they look alike",
        procedure: "a test",
        ts: NOW.toISOString(),
        proposedBy,
        origin,
      });
    assert.equal((await h.call("vocabulary.proposals.generate", {})).withdrawn, 1);
    const all = (await h.call("vocabulary.proposals.list", {})).proposals;
    const stateOf = (form: string) => all.find(({ forms }) => forms.includes(form))?.state;
    assert.equal(stateOf("ectothermy"), "withdrawn");
    assert.equal(stateOf("heat"), "pending");
  }));

test("a person accepts: the forms become a concept, the vocabulary changes and the proposal is closed", () =>
  withHarness(async (h) => {
    await seed(h);
    await h.call("vocabulary.proposals.generate", {});
    const fem = (await h.call("vocabulary.proposals.list", {})).proposals.find(
      (p) => p.origin === "acronym",
    );
    h.events.length = 0;
    const accepted = await h.call("vocabulary.proposal.accept", {
      proposalId: fem?.id ?? "",
      preferredLabel: "finite element method (FEM)",
    });
    assert.equal(accepted.created, true);
    const { concepts } = await h.call("vocabulary.concepts.list", {});
    assert.equal(concepts[0]?.preferredLabel, "finite element method (FEM)");
    assert.deepEqual(concepts[0]?.forms, ["fem", "finite element method"]);
    assert.ok(h.events.some((e) => e.event === "vocabulary.changed"));
    assert.ok(h.events.some((e) => e.event === "vocabulary.proposals.changed"));
    const after = (await h.call("vocabulary.proposals.list", {})).proposals.find(
      (p) => p.id === fem?.id,
    );
    assert.equal(after?.state, "accepted");
    assert.equal(after?.conceptId, accepted.conceptId);
    assert.equal(
      errorOf(await h.raw("vocabulary.proposal.accept", { proposalId: fem?.id ?? "" })).code,
      "rejected",
    );
  }));

test("forms already bound together withdraw the pending proposal on the next generation", () =>
  withHarness(async (h) => {
    await seed(h);
    await h.call("vocabulary.proposals.generate", {});
    await h.call("vocabulary.concept.bind", {
      preferredLabel: "FEM",
      forms: ["fem", "finite element method"],
    });
    const generated = await h.call("vocabulary.proposals.generate", {});
    assert.equal(generated.withdrawn, 1);
    assert.equal(
      (await h.call("vocabulary.proposals.list", { state: "withdrawn" })).proposals.length,
      1,
    );
    assert.equal((await h.call("vocabulary.proposals.list", {})).counts.pending, 1);
  }));

test("a proposal whose forms sit in two concepts is blocked and cannot be accepted", () =>
  withHarness(async (h) => {
    await seed(h);
    await h.call("vocabulary.proposals.generate", {});
    await h.call("keywords.manual.create", { label: "elastic" });
    await h.call("keywords.manual.create", { label: "numerical" });
    await h.call("vocabulary.concept.bind", { preferredLabel: "A", forms: ["fem", "elastic"] });
    await h.call("vocabulary.concept.bind", {
      preferredLabel: "B",
      forms: ["finite element method", "numerical"],
    });
    const { proposals, counts } = await h.call("vocabulary.proposals.list", { state: "pending" });
    const fem = proposals.find((p) => p.origin === "acronym");
    assert.equal(fem?.blocked?.form, "fem");
    assert.equal(fem?.blocked?.conceptLabel, "A");
    assert.equal(counts.blocked, 1);
    assert.equal(
      errorOf(await h.raw("vocabulary.proposal.accept", { proposalId: fem?.id ?? "" })).code,
      "rejected",
    );
  }));

test("a person splits: the labels stay apart, the reason is kept and nothing is bound", () =>
  withHarness(async (h) => {
    await seed(h);
    await h.call("vocabulary.proposals.generate", {});
    const [first] = (await h.call("vocabulary.proposals.list", {})).proposals;
    await h.call("vocabulary.proposal.split", {
      proposalId: first?.id ?? "",
      reason: "Two techniques",
    });
    const after = (await h.call("vocabulary.proposals.list", {})).proposals.find(
      (p) => p.id === first?.id,
    );
    assert.equal(after?.state, "split");
    assert.equal(after?.reason, "Two techniques");
    assert.deepEqual((await h.call("vocabulary.concepts.list", {})).concepts, []);
  }));

test("a person undoes a decision: the proposal waits again and only what accepting bound leaves the concept", () =>
  withHarness(async (h) => {
    await seed(h);
    await h.call("vocabulary.proposals.generate", {});
    const id =
      (await h.call("vocabulary.proposals.list", {})).proposals.find((p) => p.origin === "acronym")
        ?.id ?? "";
    const stateOf = async () =>
      (await h.call("vocabulary.proposals.list", {})).proposals.find((p) => p.id === id)?.state;
    const concepts = async () => (await h.call("vocabulary.concepts.list", {})).concepts;
    await h.call("vocabulary.proposal.accept", { proposalId: id });
    await h.call("vocabulary.proposal.reopen", { proposalId: id });
    assert.equal(await stateOf(), "pending");
    assert.deepEqual(await concepts(), [], "the concept that accepting made is gone");
    // One of the two words had a term already: undoing takes out the other word only.
    const forms = (await h.call("keywords.provenance", {})).keywords.map((k) => k.normalForm);
    const other = forms.find((form) => !["fem", "finite element method"].includes(form)) ?? "";
    await h.call("vocabulary.concept.bind", { preferredLabel: "FEM", forms: ["fem", other] });
    await h.call("vocabulary.proposal.accept", { proposalId: id });
    assert.equal((await concepts())[0]?.forms.length, 3);
    await h.call("vocabulary.proposal.reopen", { proposalId: id });
    assert.deepEqual([...((await concepts())[0]?.forms ?? [])].sort(), ["fem", other].sort());
    await h.call("vocabulary.proposal.reject", { proposalId: id });
    await h.call("vocabulary.proposal.reopen", { proposalId: id });
    assert.equal(await stateOf(), "pending");
    assert.equal(
      errorOf(await h.raw("vocabulary.proposal.reopen", { proposalId: id })).code,
      "rejected",
    );
  }));

test("decisions survive a restart: they are lines in the library's vocabulary folder", () =>
  withHarness(async (h) => {
    await seed(h);
    await h.call("vocabulary.proposals.generate", {});
    const [first] = (await h.call("vocabulary.proposals.list", {})).proposals;
    await h.call("vocabulary.proposal.reject", { proposalId: first?.id ?? "" });
    const lines = readFileSync(join(h.fixture.thesisRoot, "vocabulary/proposals.jsonl"), "utf8")
      .trim()
      .split("\n");
    assert.deepEqual(
      lines.map((l) => (JSON.parse(l) as { type: string }).type),
      ["proposal.proposed", "proposal.proposed", "proposal.rejected"],
    );
  }));

test("an unknown proposal is refused", () =>
  withHarness(async ({ raw }) => {
    assert.equal(
      errorOf(await raw("vocabulary.proposal.reject", { proposalId: "P-9999" })).code,
      "rejected",
    );
  }));

test("a decision model's probes are listed with the proposal and counted as unstable or cannot tell", () =>
  withHarness(async (h) => {
    const { proposeSameConcept } = await import("@kinquiria/harness");
    const common = {
      origin: "agent" as const,
      model: "decision model · selection",
      evidence: "Read the titles.",
      proposedBy: "agent:decision-model",
      ts: NOW.toISOString(),
      preferredLabel: "delamination",
    };
    await proposeSameConcept(h.fixture.thesisRoot, {
      ...common,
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
    await proposeSameConcept(h.fixture.thesisRoot, {
      ...common,
      forms: ["bond line", "adhesive layer"],
      decision: {
        outcome: "cannot_tell",
        packet: "titles only",
        probes: [{ shownFirst: "bond line", outcome: "cannot_tell" }],
      },
    });
    const { proposals, counts } = await h.call("vocabulary.proposals.list", {});
    assert.deepEqual({ ...counts }, { pending: 2, unstable: 1, cannotTell: 1, blocked: 0 });
    assert.equal(
      proposals.find((p) => p.verdict === "unstable")?.decision?.probes[1]?.outcome,
      "different",
    );
    assert.equal(
      proposals.find((p) => p.verdict === "unstable")?.model,
      "decision model · selection",
    );
  }));

/** A vocabulary of three subjects, as a table: two names of the library's own, one name it lacks, and nothing of it. */
const SUBJECTS = `code,name,synonyms
74S05,Finite element method,FEM
74A45,Cycle counting,Rainflow counting
99Z99,Stochastic calculus,Itô calculus
`;

test("a vocabulary the person chose finds two names of one subject, and the subject one keyword belongs to", () =>
  withHarness(async (h) => {
    await seed(h);
    const path = join(h.fixture.projectDir, "msc.csv");
    writeFileSync(path, SUBJECTS);
    assert.deepEqual(await h.call("vocabulary.importFile", { path }), {
      vocabulary: "msc",
      subjects: 3,
      proposed: 2,
      known: 0,
    });
    assert.deepEqual((await h.call("vocabulary.concepts.list", {})).concepts, [], "binds nothing");
    const { proposals } = await h.call("vocabulary.proposals.list", { state: "pending" });
    const [pair, subject] = proposals;
    assert.deepEqual(pair?.forms, ["finite element method", "fem"]);
    assert.deepEqual(pair?.vocabulary, { name: "msc", code: "74S05" });
    assert.equal(pair?.inBoth, 1);
    assert.deepEqual(subject?.labels, ["Cycle counting", "rainflow counting"]);
    assert.deepEqual(subject?.sourceCounts, [0, 1]);
    assert.deepEqual(subject?.vocabulary, { name: "msc", code: "74A45", adds: "cycle counting" });
    assert.equal(subject?.inBoth, undefined);
    assert.equal((await h.call("vocabulary.importFile", { path })).known, 2, "asks once");

    const forms = async () =>
      (await h.call("keywords.provenance", {})).keywords.map((entry) => entry.normalForm);
    const proposalId = subject?.id ?? "";
    await h.call("vocabulary.proposal.accept", { proposalId });
    const [term] = (await h.call("vocabulary.concepts.list", {})).concepts;
    assert.equal(term?.preferredLabel, "Cycle counting");
    assert.deepEqual([...(term?.forms ?? [])], ["cycle counting", "rainflow counting"]);
    assert.ok((await forms()).includes("cycle counting"));
    await h.call("vocabulary.proposal.reopen", { proposalId });
    assert.deepEqual((await h.call("vocabulary.concepts.list", {})).concepts, []);
    assert.ok(!(await forms()).includes("cycle counting"), "the name it wrote is gone too");
  }));

test("a file that is no vocabulary, or is not there, is refused in words", () =>
  withHarness(async (h) => {
    const path = join(h.fixture.projectDir, "data.csv");
    writeFileSync(path, "x,y\n1,2\n");
    const refused = errorOf(await h.raw("vocabulary.importFile", { path }));
    assert.equal(refused.code, "not_a_vocabulary");
    assert.match(refused.message, /no column for the name/);
    errorOf(await h.raw("vocabulary.importFile", { path: `${path}.missing` }));
  }));
