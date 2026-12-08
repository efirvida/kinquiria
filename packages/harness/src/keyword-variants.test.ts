import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { layoutPath } from "@kinquiria/core";
import {
  type DecisionPort,
  type KeywordSource,
  probeSameConcept,
  proposeKeywordVariants,
  proposePairByDecision,
  proposeVariantsInLibrary,
} from "./keyword-variants.js";
import { listConcepts } from "./vocabulary.js";
import { listVocabularyProposals } from "./vocabulary-proposals.js";

const NOW = () => new Date("2026-10-30T10:00:00.000Z");
const MODEL = "claude-haiku-5-5";

const sources: KeywordSource[] = [
  {
    qualifiedRef: "thesis:S-1",
    title: "Debonding of scarf joints",
    year: 2021,
    keywords: ["Debonding", "Scarf joint"],
  },
  {
    qualifiedRef: "thesis:S-2",
    title: "Delamination in laminates",
    year: 2019,
    keywords: ["Delamination"],
  },
  {
    qualifiedRef: "thesis:S-3",
    title: "Interface failure",
    year: 2022,
    keywords: ["debonding", "Delamination"],
  },
  { qualifiedRef: "thesis:S-4", title: "Unrelated", keywords: ["Fatigue"] },
];

function workspace(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), "keyword-variants-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const request = {
  labels: ["Debonding", "Delamination"],
  evidence: "Both describe interface separation in the abstracts of S-3.",
  packet: "with abstract",
  model: MODEL,
};

describe("proposeKeywordVariants (the agent's tool core)", () => {
  it("records a pending agent proposal with the model, packet, counts and examples, and binds nothing", async (t) => {
    const root = workspace(t);
    const out = await proposeKeywordVariants(root, request, sources, NOW);
    assert.equal(out.created, true);
    const [proposal] = listVocabularyProposals(root);
    assert.ok(proposal);
    assert.equal(proposal.origin, "agent");
    assert.equal(proposal.state, "pending");
    assert.equal(proposal.model, MODEL);
    assert.equal(proposal.proposedBy, `agent:${MODEL}`);
    assert.equal(proposal.evidence, request.evidence);
    assert.equal(proposal.packet, "with abstract");
    assert.deepEqual(proposal.forms, ["debonding", "delamination"]);
    assert.deepEqual(proposal.labels, ["Debonding", "Delamination"]);
    assert.deepEqual(proposal.sourceCounts, [2, 2]);
    assert.equal(proposal.inBoth, 1);
    assert.deepEqual(
      proposal.examples?.map((e) => e.ref),
      ["thesis:S-3", "thesis:S-1", "thesis:S-2"],
    );
    assert.equal(proposal.decision, undefined);
    assert.deepEqual(listConcepts(root), []);
  });

  it("finds the existing proposal for the same set of forms, in any order or spelling", async (t) => {
    const root = workspace(t);
    const first = await proposeKeywordVariants(root, request, sources, NOW);
    const again = await proposeKeywordVariants(
      root,
      { ...request, labels: ["delamination", "DEBONDING"] },
      sources,
      NOW,
    );
    assert.deepEqual(again, { proposalId: first.proposalId, created: false });
    assert.equal(listVocabularyProposals(root).length, 1);
  });

  it("proposes three or more forms as one set", async (t) => {
    const root = workspace(t);
    const out = await proposeKeywordVariants(
      root,
      { ...request, labels: ["Debonding", "Delamination", "Scarf joint"] },
      sources,
      NOW,
    );
    assert.equal(out.created, true);
    assert.equal(listVocabularyProposals(root)[0]?.forms.length, 3);
    assert.equal(listVocabularyProposals(root)[0]?.inBoth, 0);
  });

  it("only offers examples the library has, and keeps the agent's chosen sources first", async (t) => {
    const root = workspace(t);
    await proposeKeywordVariants(root, { ...request, refs: ["thesis:S-2"] }, sources, NOW);
    assert.equal(listVocabularyProposals(root)[0]?.examples?.[0]?.ref, "thesis:S-2");
    await assert.rejects(
      proposeKeywordVariants(workspace(t), { ...request, refs: ["thesis:S-99"] }, sources, NOW),
      /thesis:S-99/,
    );
  });

  it("refuses labels that are not keywords of the library, fewer than two forms, or no model", async (t) => {
    const root = workspace(t);
    await assert.rejects(
      proposeKeywordVariants(root, { ...request, labels: ["Debonding", "Cracking"] }, sources, NOW),
      /Cracking/,
    );
    await assert.rejects(
      proposeKeywordVariants(
        root,
        { ...request, labels: ["Debonding", "debonding"] },
        sources,
        NOW,
      ),
      /at least two/,
    );
    await assert.rejects(
      proposeKeywordVariants(root, { ...request, model: " " }, sources, NOW),
      /model/,
    );
    await assert.rejects(
      proposeKeywordVariants(root, { ...request, packet: "everything" }, sources, NOW),
      /packet/,
    );
    await assert.rejects(
      proposeKeywordVariants(root, { ...request, evidence: " " }, sources, NOW),
      /evidence/,
    );
    assert.deepEqual(listVocabularyProposals(root), []);
  });

  it("suggests the label more sources print unless the agent names one", async (t) => {
    const root = workspace(t);
    await proposeKeywordVariants(root, request, sources, NOW);
    assert.equal(listVocabularyProposals(root)[0]?.preferredLabel, "Debonding");
    const other = workspace(t);
    await proposeKeywordVariants(
      other,
      { ...request, preferredLabel: "Delamination" },
      sources,
      NOW,
    );
    assert.equal(listVocabularyProposals(other)[0]?.preferredLabel, "Delamination");
  });
});

/** A fake model: answers by the order the labels are shown in. */
const fake = (
  answer: (first: string, second: string) => string,
): DecisionPort & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    async judge({ first, second }) {
      calls.push(`${first}|${second}`);
      return { outcome: answer(first, second) as never };
    },
  };
};

describe("probeSameConcept (two label orders)", () => {
  const pair = {
    labels: ["Debonding", "Delamination"] as const,
    packet: "titles only",
    context: "titles",
  };

  it("asks once in each order", async () => {
    const model = fake(() => "same_concept");
    await probeSameConcept(model, pair);
    assert.deepEqual(model.calls, ["Debonding|Delamination", "Delamination|Debonding"]);
  });

  it("stable same_concept: a proposal with its decision and no verdict", async () => {
    const result = await probeSameConcept(
      fake(() => "same_concept"),
      pair,
    );
    assert.equal(result.verdict, undefined);
    assert.equal(result.propose, true);
    assert.deepEqual(result.decision, {
      outcome: "same_concept",
      packet: "titles only",
      probes: [
        { shownFirst: "Debonding", outcome: "same_concept" },
        { shownFirst: "Delamination", outcome: "same_concept" },
      ],
    });
  });

  it("outcomes that differ with the order: unstable", async () => {
    const result = await probeSameConcept(
      fake((first) => (first === "Debonding" ? "same_concept" : "different")),
      pair,
    );
    assert.equal(result.verdict, "unstable");
    assert.equal(result.propose, true);
    assert.equal(result.decision.probes[1]?.outcome, "different");
  });

  it("cannot_tell in either order: cannot-tell", async () => {
    const result = await probeSameConcept(
      fake(() => "cannot_tell"),
      pair,
    );
    assert.equal(result.verdict, "cannot-tell");
    assert.equal(result.propose, true);
    const mixed = await probeSameConcept(
      fake((first) => (first === "Debonding" ? "cannot_tell" : "same_concept")),
      pair,
    );
    assert.equal(mixed.verdict, "cannot-tell");
  });

  it("stable different or related_not_same: nothing to propose", async () => {
    for (const outcome of ["different", "related_not_same"]) {
      const result = await probeSameConcept(
        fake(() => outcome),
        pair,
      );
      assert.equal(result.propose, false, outcome);
      assert.equal(result.verdict, undefined);
    }
    const flip = await probeSameConcept(
      fake((first) => (first === "Debonding" ? "different" : "related_not_same")),
      pair,
    );
    assert.equal(flip.verdict, "unstable");
    assert.equal(flip.propose, false);
  });

  it("an answer outside the four outcomes is an error, not a guess", async () => {
    await assert.rejects(
      probeSameConcept(
        fake(() => "maybe"),
        pair,
      ),
      /outcome/,
    );
  });
});

describe("proposePairByDecision", () => {
  it("records the stable, unstable and cannot-tell decisions as agent proposals; the rest nothing", async (t) => {
    const root = workspace(t);
    const base = { model: MODEL, packet: "titles only", context: "titles" };
    const stable = await proposePairByDecision(
      root,
      fake(() => "same_concept"),
      {
        ...base,
        labels: ["Debonding", "Delamination"],
      },
      sources,
      NOW,
    );
    assert.equal(stable.recorded, true);
    const unstable = await proposePairByDecision(
      root,
      fake((first) => (first === "Debonding" ? "same_concept" : "different")),
      { ...base, labels: ["Debonding", "Scarf joint"] },
      sources,
      NOW,
    );
    assert.equal(unstable.recorded, true);
    const unsure = await proposePairByDecision(
      root,
      fake(() => "cannot_tell"),
      {
        ...base,
        labels: ["Delamination", "Scarf joint"],
      },
      sources,
      NOW,
    );
    assert.equal(unsure.recorded, true);
    const no = await proposePairByDecision(
      root,
      fake(() => "different"),
      {
        ...base,
        labels: ["Fatigue", "Scarf joint"],
      },
      sources,
      NOW,
    );
    assert.equal(no.recorded, false);

    const proposals = listVocabularyProposals(root);
    assert.equal(proposals.length, 3);
    assert.ok(
      proposals.every((p) => p.origin === "agent" && p.model === MODEL && p.state === "pending"),
    );
    assert.deepEqual(
      proposals.map((p) => p.verdict),
      [undefined, "unstable", "cannot-tell"],
    );
    assert.equal(proposals[0]?.decision?.probes.length, 2);
    assert.deepEqual(listConcepts(root), []);
  });
});

describe("proposeVariantsInLibrary (what the tool runs)", () => {
  function library(t: { after(fn: () => void): void }) {
    const root = workspace(t);
    const put = (dir: string, id: string, record: Record<string, unknown>) => {
      mkdirSync(join(root, "lib/library", dir), { recursive: true });
      writeFileSync(
        join(root, "lib/library", dir, `${id}.json`),
        JSON.stringify({
          recordVersion: "library-record.v1",
          id,
          provenance: { importId: "I-1", origin: "import:I-1@1" },
          ...record,
        }),
      );
    };
    mkdirSync(join(root, "lib"), { recursive: true });
    writeFileSync(
      join(root, "lib/library.json"),
      JSON.stringify({ id: "thesis", name: "Thesis", createdAt: "2026-10-01T00:00:00.000Z" }),
    );
    put("keywords", "K-0001", { label: "Debonding" });
    put("keywords", "K-0002", { label: "Delamination" });
    for (const [n, kw] of [
      [1, ["K-0001", "K-0002"]],
      [2, ["K-0002"]],
    ] as const) {
      put("sources", `S-000${n}`, {
        title: `Paper ${n}`,
        workKind: "article",
        externalIds: [],
        keywordLabels: kw,
        collectionIds: [],
      });
      put("versions", `V-000${n}`, {
        sourceId: `S-000${n}`,
        versionKind: "publication",
        title: `Paper ${n}`,
        relations: [],
        assetIds: [],
      });
    }
    return root;
  }

  it("reads the library's sources, records the proposal under the model of the session", async (t) => {
    const root = library(t);
    const out = await proposeVariantsInLibrary(
      { workspace: root, libraryRoot: "lib", ...request },
      { model: MODEL, now: NOW },
    );
    assert.equal(out.created, true);
    // The proposal belongs to the library (ADR-0038), not to the project around it.
    const [proposal] = listVocabularyProposals(join(root, "lib"));
    assert.equal(proposal?.model, MODEL);
    assert.deepEqual(proposal?.sourceCounts, [1, 2]);
    assert.equal(proposal?.examples?.[0]?.ref, "thesis:S-0001");
    assert.deepEqual(listConcepts(join(root, "lib")), []);
    assert.deepEqual(listVocabularyProposals(root), []);
  });

  it("refuses to propose into a library that the project marks read-only", async (t) => {
    const root = library(t);
    mkdirSync(layoutPath(root, "applicationFolder"), { recursive: true });
    writeFileSync(
      layoutPath(root, "librarySelection"),
      JSON.stringify({ resolution: ["thesis"], policies: { thesis: { read_only: true } } }),
    );
    await assert.rejects(
      proposeVariantsInLibrary(
        { workspace: root, libraryRoot: "lib", ...request },
        { model: MODEL, now: NOW },
      ),
      /thesis is read-only/,
    );
    assert.deepEqual(listVocabularyProposals(join(root, "lib")), []);
  });

  it("refuses a session that does not know its model, and a root outside the workspace", async (t) => {
    const root = library(t);
    await assert.rejects(
      proposeVariantsInLibrary({ workspace: root, libraryRoot: "lib", ...request }, {}),
      /model/,
    );
    await assert.rejects(
      proposeVariantsInLibrary(
        { workspace: root, libraryRoot: "../elsewhere", ...request },
        { model: MODEL },
      ),
    );
  });
});
