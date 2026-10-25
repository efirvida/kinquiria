import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { sha256Hex } from "@gentle-science/ledger";
import {
  addOrcidAliases,
  admitImport,
  authorAliasesOf,
  authorDecisionFor,
  bibliometrics,
  bindConcept,
  decideAffiliation,
  decideAuthors,
  decideEquivalence,
  equivalenceProposals,
  type IngestedEntry,
  loadCatalogState,
  loadLibraryState,
  proposeEquivalence,
  recordAffiliationProposal,
  unbindConcept,
} from "./index.js";

const TS = "2026-10-25T12:00:00.000Z";
const ACTOR = { id: "agent:harness" };
const ORCID = "0000-0002-1825-0097";
let root: string;

function entry(position: number, fields: IngestedEntry["fields"]): IngestedEntry {
  const raw = JSON.stringify(fields);
  return { position, raw, rawHash: sha256Hex(raw), fields, problems: [] };
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "curation-"));
  const entries = [
    entry(0, {
      title: "Adaptive meshes",
      doi: "10.1000/a",
      year: "2015",
      authors: ["Okonkwo, Ada", "Lee, B."],
      abstract: "We adapt meshes to the error.",
      keywords: ["FEM", "finite element method", "mesh"],
      authorDetails: [
        { orcid: ORCID, affiliations: [{ name: "Univ. of Somewhere" }] },
        { affiliations: [{ name: "Other Lab", ror: "042nb2s44", country: "CH" }] },
      ],
    }),
    entry(1, {
      title: "Error estimators",
      doi: "10.1000/b",
      year: "2016",
      authors: ["Okonkwo, A."],
      keywords: ["finite-element method"],
      authorDetails: [{ affiliations: [{ name: "Univ. of Somewhere" }] }],
    }),
  ];
  const out = await admitImport({
    root,
    importId: "I-0001",
    format: "csl-json",
    adapterVersion: "test.v1",
    payloadHash: sha256Hex(JSON.stringify(entries)),
    entries,
    state: loadLibraryState(root),
    actor: ACTOR,
    ts: TS,
  });
  assert.equal(out.accepted, true, JSON.stringify(out.problems));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const state = () => loadCatalogState(root).state;
const label = (text: string) => state().keywordLabels.find((l) => l.label === text)?.id as string;
const author = (name: string) =>
  state().authors.find((a) => a.displayName.startsWith(name))?.id as string;

describe("abstracts (#157)", () => {
  it("are stored on the version at admission", () => {
    const v = state().versions.find((x) => x.title === "Adaptive meshes");
    assert.equal(v?.abstract, "We adapt meshes to the error.");
    assert.equal(state().versions.find((x) => x.title === "Error estimators")?.abstract, undefined);
  });
});

describe("concept bindings can be undone (#157)", () => {
  it("unbinding frees the labels, keeps the history, and needs an approver", async () => {
    const bound = await bindConcept({
      root,
      preferredLabel: "FEM",
      labelIds: [label("FEM"), label("finite element method")],
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(
      (
        await unbindConcept({
          root,
          conceptId: bound.conceptId as string,
          approvedBy: " ",
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      false,
    );
    const out = await unbindConcept({
      root,
      conceptId: bound.conceptId as string,
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(out.accepted, true, JSON.stringify(out.problems));
    assert.equal(state().concepts.length, 0, "no effective concept");
    assert.equal(
      readdirSync(join(root, "library/concepts")).length,
      1,
      "the binding record is kept",
    );
    const again = await bindConcept({
      root,
      preferredLabel: "FEM",
      labelIds: [label("FEM"), label("finite element method")],
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(again.accepted, true, JSON.stringify(again.problems));
    assert.notEqual(again.conceptId, bound.conceptId);
  });

  it("splitting removes some labels; a concept left with fewer than two labels is no longer a concept", async () => {
    const ids = [label("FEM"), label("finite element method"), label("mesh")];
    const bound = await bindConcept({
      root,
      preferredLabel: "FEM",
      labelIds: ids,
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    await unbindConcept({
      root,
      conceptId: bound.conceptId as string,
      labelIds: [label("FEM")],
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.deepEqual(
      state()
        .concepts[0]?.equivalences.map((e) => e.labelId)
        .sort(),
      ids.slice(1).sort(),
    );
    await unbindConcept({
      root,
      conceptId: bound.conceptId as string,
      labelIds: [label("finite element method")],
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(state().concepts.length, 0);
  });
});

describe("pending equivalence queue (#157)", () => {
  it("a proposal is pending; accepting binds a concept and records the decision", async () => {
    const p = await proposeEquivalence({
      root,
      preferredLabel: "FEM",
      labelIds: [label("FEM"), label("finite element method")],
      origin: { kind: "vocabulary", vocabulary: "openalex-concepts" },
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(p.accepted, true, JSON.stringify(p.problems));
    assert.equal(equivalenceProposals(root)[0]?.status, "pending");
    assert.equal(state().concepts.length, 0, "a proposal binds nothing");
    const d = await decideEquivalence({
      root,
      proposalId: p.id as string,
      decision: "accept",
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(d.accepted, true, JSON.stringify(d.problems));
    const [view] = equivalenceProposals(root);
    assert.equal(view?.status, "accepted");
    assert.ok(view?.conceptId);
    assert.equal(state().concepts.length, 1);
    assert.equal(
      (
        await decideEquivalence({
          root,
          proposalId: p.id as string,
          decision: "reject",
          approvedBy: "human:ada",
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      false,
      "decided once",
    );
  });

  it("rejecting records the decision and binds nothing; a label already bound is refused up front", async () => {
    const p = await proposeEquivalence({
      root,
      preferredLabel: "FEM",
      labelIds: [label("FEM"), label("finite element method")],
      origin: { kind: "agent" },
      actor: ACTOR,
      ts: TS,
    });
    await decideEquivalence({
      root,
      proposalId: p.id as string,
      decision: "reject",
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(equivalenceProposals(root)[0]?.status, "rejected");
    await bindConcept({
      root,
      preferredLabel: "FEM",
      labelIds: [label("FEM"), label("finite element method")],
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    const late = await proposeEquivalence({
      root,
      preferredLabel: "x",
      labelIds: [label("FEM"), label("mesh")],
      origin: { kind: "agent" },
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(late.accepted, false);
    assert.match(late.problems.join(";"), /already bound/);
  });
});

describe("author decisions (#156)", () => {
  it("a person decides two authors are the same; a later decision reverses it; history stays", async () => {
    const [a, b] = [author("Ada Okonkwo"), author("A. Okonkwo")];
    assert.ok(a && b && a !== b);
    assert.equal(
      (
        await decideAuthors({
          root,
          authorIds: [a, b],
          decision: "same-person",
          approvedBy: " ",
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      false,
    );
    await decideAuthors({
      root,
      authorIds: [a, b],
      decision: "same-person",
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(authorDecisionFor(state(), a, b)?.decision, "same-person");
    await decideAuthors({
      root,
      authorIds: [b, a],
      decision: "different-people",
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(authorDecisionFor(state(), a, b)?.decision, "different-people");
    assert.equal(state().authorDecisions?.length, 2);
  });

  it("refuses the same author twice or an unknown author", async () => {
    const a = author("Ada Okonkwo");
    assert.equal(
      (
        await decideAuthors({
          root,
          authorIds: [a, a],
          decision: "same-person",
          approvedBy: "h",
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      false,
    );
    assert.equal(
      (
        await decideAuthors({
          root,
          authorIds: [a, "A-9999"],
          decision: "same-person",
          approvedBy: "h",
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      false,
    );
  });
});

describe("ORCID aliases (#156)", () => {
  it("adds name variants as documented aliases only for an author holding that ORCID; replays add nothing", async () => {
    const a = author("Ada Okonkwo");
    const out = await addOrcidAliases({
      root,
      authorId: a,
      orcid: ORCID,
      nameVariants: ["A. Okonkwo", "Ada N. Okonkwo"],
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(out.accepted, true, JSON.stringify(out.problems));
    const aliases = authorAliasesOf(state(), a);
    assert.ok(aliases.some((x) => x.value === "Ada N. Okonkwo" && x.origin === `orcid:${ORCID}`));
    const again = await addOrcidAliases({
      root,
      authorId: a,
      orcid: ORCID,
      nameVariants: ["A. Okonkwo"],
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(again.replay, true);
    const b = author("A. Okonkwo");
    assert.equal(
      (
        await addOrcidAliases({
          root,
          authorId: b,
          orcid: ORCID,
          nameVariants: ["x"],
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      false,
      "the ORCID is not asserted for this author",
    );
  });
});

describe("affiliations resolved to ROR (#156)", () => {
  it("a proposal keeps the candidates; a person's decision is what institution and country tables use", async () => {
    const before = bibliometrics(state());
    assert.ok(before.byInstitution.rows.some((r) => r.key === "Univ. of Somewhere"));
    const p = await recordAffiliationProposal({
      root,
      text: "Univ. of Somewhere",
      candidates: [
        {
          ror: "05abc1234",
          name: "University of Somewhere",
          country: "ZA",
          score: 0.93,
          chosen: true,
        },
      ],
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(p.accepted, true, JSON.stringify(p.problems));
    assert.ok(
      bibliometrics(state()).byInstitution.rows.some((r) => r.key === "Univ. of Somewhere"),
      "a proposal changes no table",
    );
    const d = await decideAffiliation({
      root,
      proposalId: p.id as string,
      ror: "05abc1234",
      approvedBy: "human:ada",
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(d.accepted, true, JSON.stringify(d.problems));
    const after = bibliometrics(state());
    assert.equal(after.byInstitution.rows.find((r) => r.key === "05abc1234")?.count, 2);
    assert.ok(!after.byInstitution.rows.some((r) => r.key === "Univ. of Somewhere"));
    assert.equal(after.byCountry.rows.find((r) => r.key === "ZA")?.count, 2);
    assert.equal(after.byCountry.rows.find((r) => r.key === "CH")?.count, 1);
  });

  it("a decision must pick one of the proposal's candidates, or none", async () => {
    const p = await recordAffiliationProposal({
      root,
      text: "Other Lab",
      candidates: [{ ror: "042nb2s44", name: "Other Lab", score: 0.5, chosen: false }],
      actor: ACTOR,
      ts: TS,
    });
    assert.equal(
      (
        await decideAffiliation({
          root,
          proposalId: p.id as string,
          ror: "0zzzzzz00",
          approvedBy: "h",
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      false,
    );
    assert.equal(
      (
        await decideAffiliation({
          root,
          proposalId: p.id as string,
          ror: null,
          approvedBy: "h",
          actor: ACTOR,
          ts: TS,
        })
      ).accepted,
      true,
    );
  });
});
