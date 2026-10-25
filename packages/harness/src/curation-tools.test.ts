import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { HttpClient } from "@gentle-science/discovery";
import { sha256Hex } from "@gentle-science/ledger";
import {
  admitImport,
  type IngestedEntry,
  loadCatalogState,
  loadLibraryState,
} from "@gentle-science/library";
import {
  addAuthorOrcidAliases,
  decideAffiliationTool,
  decideAuthorPair,
  decideKeywordEquivalence,
  proposeKeywordEquivalence,
  readEquivalenceQueue,
  resolveAffiliation,
  unbindKeywordConcept,
} from "./index.js";

const ORCID = "0000-0002-1825-0097";
let workspace: string;
const where = () => ({ workspace, libraryRoot: "lib" });
const root = () => join(workspace, "lib");
const asked: string[] = [];
const person = (answer = true) => ({
  hasUI: true,
  confirm: async (title: string, message: string) => {
    asked.push(`${title}\n${message}`);
    return answer;
  },
});
const noPerson = { hasUI: false, confirm: async () => true };
const json = (body: unknown): HttpClient => ({
  get: async () => ({ status: 200, headers: {}, body: JSON.stringify(body) }),
});

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "curation-tools-"));
  asked.length = 0;
  const e = (position: number, fields: IngestedEntry["fields"]): IngestedEntry => {
    const raw = JSON.stringify(fields);
    return { position, raw, rawHash: sha256Hex(raw), fields, problems: [] };
  };
  const entries = [
    e(0, {
      title: "A",
      doi: "10.1000/a",
      authors: ["Okonkwo, Ada"],
      keywords: ["FEM", "finite element method"],
      authorDetails: [{ orcid: ORCID, affiliations: [{ name: "Univ. of Somewhere" }] }],
    }),
    e(1, { title: "B", doi: "10.1000/b", authors: ["Okonkwo, A."], keywords: ["mesh"] }),
  ];
  const out = await admitImport({
    root: root(),
    importId: "I-0001",
    format: "csl-json",
    adapterVersion: "t",
    payloadHash: sha256Hex("x"),
    entries,
    state: loadLibraryState(root()),
    actor: { id: "t" },
    ts: "2026-10-25T12:00:00.000Z",
  });
  assert.equal(out.accepted, true, JSON.stringify(out.problems));
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

const state = () => loadCatalogState(root()).state;
const label = (t: string) => state().keywordLabels.find((l) => l.label === t)?.id as string;

describe("curation tools", () => {
  it("equivalences: the agent proposes freely; a person accepts in a dialog that shows the labels", async () => {
    const p = await proposeKeywordEquivalence({
      ...where(),
      preferredLabel: "FEM",
      labelIds: [label("FEM"), label("finite element method")],
      origin: { kind: "agent" },
    });
    assert.equal(p.status, "proposed", JSON.stringify(p.problems));
    assert.equal(readEquivalenceQueue({ ...where(), status: "pending" }).proposals.length, 1);
    await assert.rejects(
      decideKeywordEquivalence(
        { ...where(), proposalId: p.id as string, decision: "accept" },
        { ui: noPerson },
      ),
      /needs a person/,
    );
    const d = await decideKeywordEquivalence(
      { ...where(), proposalId: p.id as string, decision: "accept" },
      { ui: person() },
    );
    assert.equal(d.status, "accepted", JSON.stringify(d.problems));
    assert.match(asked.at(-1) ?? "", /FEM[\s\S]*finite element method/);
    assert.equal(state().concepts.length, 1);
  });

  it("unbinding a concept needs a person", async () => {
    const p = await proposeKeywordEquivalence({
      ...where(),
      preferredLabel: "FEM",
      labelIds: [label("FEM"), label("finite element method")],
      origin: { kind: "agent" },
    });
    await decideKeywordEquivalence(
      { ...where(), proposalId: p.id as string, decision: "accept" },
      { ui: person() },
    );
    const conceptId = state().concepts[0]?.id as string;
    await assert.rejects(
      unbindKeywordConcept({ ...where(), conceptId }, { ui: noPerson }),
      /needs a person/,
    );
    assert.equal(
      (await unbindKeywordConcept({ ...where(), conceptId }, { ui: person(false) })).status,
      "declined",
    );
    assert.equal(
      (await unbindKeywordConcept({ ...where(), conceptId }, { ui: person() })).status,
      "unbound",
    );
    assert.equal(state().concepts.length, 0);
  });

  it("author pairs are decided by a person", async () => {
    const [a, b] = state().authors.map((x) => x.id);
    await assert.rejects(
      decideAuthorPair(
        { ...where(), authorIds: [a as string, b as string], decision: "same-person" },
        { ui: noPerson },
      ),
      /needs a person/,
    );
    const out = await decideAuthorPair(
      { ...where(), authorIds: [a as string, b as string], decision: "same-person" },
      { ui: person() },
    );
    assert.equal(out.status, "decided", JSON.stringify(out.problems));
    assert.match(asked.at(-1) ?? "", /Ada Okonkwo[\s\S]*A\. Okonkwo/);
  });

  it("ORCID aliases come from the author's own public record, with no person needed", async () => {
    const author = state().authors.find((x) => x.orcids.length > 0)?.id as string;
    const http = json({
      person: {
        name: {
          "given-names": { value: "Ada" },
          "family-name": { value: "Okonkwo" },
          "credit-name": { value: "Ada N. Okonkwo" },
        },
        "other-names": { "other-name": [{ content: "A. N. Okonkwo" }] },
      },
    });
    const out = await addAuthorOrcidAliases(
      { ...where(), authorId: author, requestBudget: 1 },
      { http },
    );
    assert.equal(out.status, "added", JSON.stringify(out.problems));
    assert.ok(state().authorAliases?.some((x) => x.value === "A. N. Okonkwo"));
  });

  it("affiliations: ROR candidates are recorded as a proposal; a person picks one", async () => {
    const http = json({
      items: [
        {
          score: 0.9,
          chosen: true,
          organization: {
            id: "https://ror.org/05abc1234",
            names: [{ value: "University of Somewhere", types: ["ror_display"] }],
            locations: [{ geonames_details: { country_code: "ZA" } }],
          },
        },
      ],
    });
    const p = await resolveAffiliation(
      { ...where(), text: "Univ. of Somewhere", requestBudget: 1 },
      { http },
    );
    assert.equal(p.status, "proposed", JSON.stringify(p));
    await assert.rejects(
      decideAffiliationTool(
        { ...where(), proposalId: p.id as string, ror: "05abc1234" },
        { ui: noPerson },
      ),
      /needs a person/,
    );
    const d = await decideAffiliationTool(
      { ...where(), proposalId: p.id as string, ror: "05abc1234" },
      { ui: person() },
    );
    assert.equal(d.status, "decided", JSON.stringify(d.problems));
    assert.match(asked.at(-1) ?? "", /University of Somewhere/);
  });
});
