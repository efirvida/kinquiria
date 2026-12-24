/**
 * People's curation decisions over the library — #156 (authors, institutions) and #157
 * (vocabulary). Every decision is its own append-only record, written through the library's
 * recoverable admission; no decision edits another record. Proposals (from a vocabulary, an
 * agent or a deterministic candidate) change nothing that counts until a person decides.
 * ADR-0005 and ADR-0011 hold throughout: the same name never implies the same person, and an
 * equivalence is always explicit.
 */

import { canonicalJson, sha256Hex } from "@kinquiria/ledger";
import {
  type AdmitImportInput,
  Counters,
  finalize,
  idsOnDisk,
  type PlannedRecord,
} from "./admission.js";
import { type CatalogState, loadCatalogState, loadLibraryState } from "./catalog.js";
import { bindConcept } from "./concepts.js";
import {
  type AffiliationCandidate,
  type AffiliationDecisionRecord,
  type AffiliationProposalRecord,
  type AuthorAlias,
  type AuthorAliasRecord,
  type AuthorDecisionRecord,
  type ConceptDecisionRecord,
  type EquivalenceDecisionRecord,
  type EquivalenceOrigin,
  type EquivalenceProposalRecord,
  LIBRARY_RECORD_VERSION,
} from "./records.js";

export interface CurationOutcome {
  readonly accepted: boolean;
  readonly replay: boolean;
  readonly id?: string;
  readonly problems: readonly string[];
}

type Actor = AdmitImportInput["actor"];
const refused = (problems: string[]): CurationOutcome => ({
  accepted: false,
  replay: false,
  problems,
});
const replayed = (id?: string): CurationOutcome => ({
  accepted: true,
  replay: true,
  ...(id ? { id } : {}),
  problems: [],
});

const DIR = {
  conceptDecisions: "library/concept-decisions",
  equivalenceProposals: "library/equivalence-proposals",
  equivalenceDecisions: "library/equivalence-decisions",
  authorDecisions: "library/author-decisions",
  authorAliases: "library/author-aliases",
  affiliationProposals: "library/affiliation-proposals",
  affiliationDecisions: "library/affiliation-decisions",
} as const;

/** Allocate ids and admit records as one recoverable transaction. */
async function admit(
  root: string,
  prefix: string,
  directory: string,
  kind: PlannedRecord["kind"],
  build: (id: string, importId: string) => object[],
  identity: Record<string, unknown>,
  actor: Actor,
  ts: string,
  note: string,
): Promise<CurationOutcome> {
  const counters = new Counters();
  counters.seed(prefix, idsOnDisk(root, directory));
  const first = counters.next(prefix);
  const importId = `${kind}-${first}`;
  const records = build(first, importId);
  const planned: PlannedRecord[] = records.map((record, i) => {
    const id = i === 0 ? first : counters.next(prefix);
    const withId = { ...record, id };
    return { kind, path: `${directory}/${id}.json`, record: withId };
  });
  const outcome = await finalize({
    input: {
      root,
      importId,
      format: "csl-json",
      adapterVersion: `${kind}.v1`,
      payloadHash: sha256Hex(canonicalJson(identity as never)),
      entries: [],
      state: loadLibraryState(root),
      actor,
      ts,
    },
    planned,
    entries: [],
    counters,
    identity,
    extraCounts: {},
    note,
  });
  return {
    accepted: outcome.accepted,
    replay: outcome.replay,
    id: first,
    problems: outcome.problems,
  };
}

const needsName = (approvedBy: string, problems: string[]) => {
  if (approvedBy.trim() === "") problems.push("approvedBy: a decision needs a name");
};

// ---- #157: undoing a concept binding

/** A person removes some labels from a concept, or (without `labelIds`) undoes the binding. */
export async function unbindConcept(input: {
  readonly root: string;
  readonly conceptId: string;
  readonly labelIds?: readonly string[];
  readonly approvedBy: string;
  readonly actor: Actor;
  readonly ts: string;
}): Promise<CurationOutcome> {
  const problems: string[] = [];
  needsName(input.approvedBy, problems);
  const concept = loadCatalogState(input.root).state.concepts.find((c) => c.id === input.conceptId);
  if (!concept) problems.push(`concept ${input.conceptId} is not in force`);
  const labelIds = input.labelIds === undefined ? undefined : [...new Set(input.labelIds)].sort();
  for (const id of labelIds ?? [])
    if (concept && !concept.equivalences.some((e) => e.labelId === id))
      problems.push(`label ${id} is not bound to ${input.conceptId}`);
  if (labelIds !== undefined && labelIds.length === 0)
    problems.push("labelIds, when given, must name at least one label");
  if (problems.length) return refused(problems);
  return admit(
    input.root,
    "CD",
    DIR.conceptDecisions,
    "concept-decision",
    (id, importId) => [
      {
        recordVersion: LIBRARY_RECORD_VERSION,
        id,
        conceptId: input.conceptId,
        ...(labelIds ? { labelIds } : {}),
        approvedBy: input.approvedBy.trim(),
        ts: input.ts,
        provenance: { importId, origin: `unbind-concept:${input.conceptId}` },
      } satisfies ConceptDecisionRecord,
    ],
    {
      route: "unbind-concept",
      conceptId: input.conceptId,
      labelIds: labelIds ?? "all",
      ts: input.ts,
    },
    input.actor,
    input.ts,
    `unbind concept ${input.conceptId}`,
  );
}

// ---- #157: pending equivalence queue

export interface EquivalenceProposalView {
  readonly proposal: EquivalenceProposalRecord;
  readonly status: "pending" | "accepted" | "rejected";
  readonly conceptId?: string;
  readonly decision?: EquivalenceDecisionRecord;
}

export function equivalenceProposals(root: string): readonly EquivalenceProposalView[] {
  const { state } = loadCatalogState(root);
  return (state.equivalenceProposals ?? []).map((proposal) => {
    const decision = (state.equivalenceDecisions ?? []).find((d) => d.proposalId === proposal.id);
    return {
      proposal,
      status: decision ? decision.decision : "pending",
      ...(decision?.conceptId ? { conceptId: decision.conceptId } : {}),
      ...(decision ? { decision } : {}),
    };
  });
}

/** Queue a proposed equivalence. It binds nothing; a label already bound is refused up front. */
export async function proposeEquivalence(input: {
  readonly root: string;
  readonly preferredLabel: string;
  readonly labelIds: readonly string[];
  readonly origin: EquivalenceOrigin;
  readonly actor: Actor;
  readonly ts: string;
}): Promise<CurationOutcome> {
  const problems: string[] = [];
  const labelIds = [...new Set(input.labelIds)].sort();
  if (labelIds.length < 2) problems.push("an equivalence needs at least two labels");
  if (input.preferredLabel.trim() === "") problems.push("preferredLabel is required");
  const { state } = loadCatalogState(input.root);
  for (const id of labelIds) {
    if (!state.keywordLabels.some((l) => l.id === id)) problems.push(`label ${id} does not exist`);
    const owner = state.concepts.find((c) => c.equivalences.some((e) => e.labelId === id));
    if (owner) problems.push(`label ${id} is already bound to concept ${owner.id}`);
  }
  if (problems.length) return refused(problems);
  const same = equivalenceProposals(input.root).find(
    (v) =>
      v.status === "pending" &&
      canonicalJson(v.proposal.labelIds as never) === canonicalJson(labelIds as never),
  );
  if (same) return replayed(same.proposal.id);
  return admit(
    input.root,
    "EP",
    DIR.equivalenceProposals,
    "equivalence-proposal",
    (id, importId) => [
      {
        recordVersion: LIBRARY_RECORD_VERSION,
        id,
        preferredLabel: input.preferredLabel.trim(),
        labelIds,
        origin: input.origin,
        proposedBy: input.actor.id,
        ts: input.ts,
        provenance: {
          importId,
          origin:
            input.origin.kind === "vocabulary"
              ? `vocabulary:${input.origin.vocabulary}`
              : `propose-equivalence:${input.origin.kind}`,
        },
      } satisfies EquivalenceProposalRecord,
    ],
    { route: "propose-equivalence", labelIds, ts: input.ts },
    input.actor,
    input.ts,
    `propose equivalence ${labelIds.join("+")}`,
  );
}

/** A person accepts (binding the concept) or rejects a queued equivalence. Decided once. */
export async function decideEquivalence(input: {
  readonly root: string;
  readonly proposalId: string;
  readonly decision: "accept" | "reject";
  readonly approvedBy: string;
  readonly actor: Actor;
  readonly ts: string;
}): Promise<CurationOutcome> {
  const problems: string[] = [];
  needsName(input.approvedBy, problems);
  const view = equivalenceProposals(input.root).find((v) => v.proposal.id === input.proposalId);
  if (!view) problems.push(`proposal ${input.proposalId} does not exist`);
  else if (view.status !== "pending")
    problems.push(`proposal ${input.proposalId} is already ${view.status}`);
  if (problems.length || !view) return refused(problems);
  let conceptId: string | undefined;
  if (input.decision === "accept") {
    const bound = await bindConcept({
      root: input.root,
      preferredLabel: view.proposal.preferredLabel,
      labelIds: view.proposal.labelIds,
      approvedBy: input.approvedBy.trim(),
      actor: input.actor,
      ts: input.ts,
    });
    if (!bound.accepted || !bound.conceptId) return refused([...bound.problems]);
    conceptId = bound.conceptId;
  }
  return admit(
    input.root,
    "ED",
    DIR.equivalenceDecisions,
    "equivalence-decision",
    (id, importId) => [
      {
        recordVersion: LIBRARY_RECORD_VERSION,
        id,
        proposalId: input.proposalId,
        decision: input.decision === "accept" ? "accepted" : "rejected",
        ...(conceptId ? { conceptId } : {}),
        approvedBy: input.approvedBy.trim(),
        ts: input.ts,
        provenance: { importId, origin: `decide-equivalence:${input.proposalId}` },
      } satisfies EquivalenceDecisionRecord,
    ],
    { route: "decide-equivalence", proposalId: input.proposalId, decision: input.decision },
    input.actor,
    input.ts,
    `${input.decision} equivalence ${input.proposalId}`,
  );
}

// ---- #156: author decisions and aliases

const group = (ids: readonly string[]) =>
  [...new Set(ids)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** The decision in force for a group of authors: the latest one recorded for those records. */
export function authorDecisionFor(
  state: CatalogState,
  ...authorIds: readonly string[]
): AuthorDecisionRecord | undefined {
  const wanted = group(authorIds).join("+");
  return (state.authorDecisions ?? [])
    .filter((d) => group(d.authorIds).join("+") === wanted)
    .at(-1);
}

/**
 * A person decides whether two or more author records are one person. A later decision about the same records reverses
 * an earlier one, and `undecided` takes it back.
 */
export async function decideAuthors(input: {
  readonly root: string;
  readonly authorIds: readonly string[];
  readonly decision: AuthorDecisionRecord["decision"];
  readonly approvedBy: string;
  readonly actor: Actor;
  readonly ts: string;
}): Promise<CurationOutcome> {
  const problems: string[] = [];
  needsName(input.approvedBy, problems);
  const authorIds = group(input.authorIds);
  const { state } = loadCatalogState(input.root);
  if (authorIds.length < 2 || authorIds.length !== input.authorIds.length)
    problems.push("the author ids must be two or more, and differ");
  for (const id of authorIds)
    if (!state.authors.some((x) => x.id === id)) problems.push(`author ${id} does not exist`);
  if (problems.length) return refused(problems);
  const current = authorDecisionFor(state, ...authorIds);
  if (current?.decision === input.decision) return replayed(current.id);
  return admit(
    input.root,
    "AD",
    DIR.authorDecisions,
    "author-decision",
    (id, importId) => [
      {
        recordVersion: LIBRARY_RECORD_VERSION,
        id,
        authorIds,
        decision: input.decision,
        approvedBy: input.approvedBy.trim(),
        ts: input.ts,
        provenance: { importId, origin: `decide-authors:${authorIds.join("+")}` },
      } satisfies AuthorDecisionRecord,
    ],
    // What it answers is part of it: the same decision taken again after another one is a new one.
    {
      route: "decide-authors",
      authorIds,
      decision: input.decision,
      ts: input.ts,
      after: current?.id ?? null,
    },
    input.actor,
    input.ts,
    `${input.decision}: ${authorIds.join(" and ")}`,
  );
}

/** Every documented alias of an author: those on its record and those added later, each with its origin. */
export function authorAliasesOf(state: CatalogState, authorId: string): readonly AuthorAlias[] {
  const own = state.authors.find((a) => a.id === authorId)?.aliases ?? [];
  const added = (state.authorAliases ?? [])
    .filter((a) => a.authorId === authorId)
    .map((a) => ({ value: a.value, origin: a.origin }));
  return [...own, ...added];
}

/**
 * Add an ORCID record's name variants as documented aliases, only for an author whose record
 * already holds that ORCID as a validated assertion. Additive and attributed; a variant already
 * recorded adds nothing.
 */
export async function addOrcidAliases(input: {
  readonly root: string;
  readonly authorId: string;
  readonly orcid: string;
  readonly nameVariants: readonly string[];
  readonly actor: Actor;
  readonly ts: string;
}): Promise<CurationOutcome> {
  const { state } = loadCatalogState(input.root);
  const author = state.authors.find((a) => a.id === input.authorId);
  if (!author) return refused([`author ${input.authorId} does not exist`]);
  if (!author.orcids.some((o) => o.value === input.orcid))
    return refused([
      `author ${input.authorId} does not hold ORCID ${input.orcid}; aliases are added only from the author's own ORCID record`,
    ]);
  const known = new Set(
    authorAliasesOf(state, input.authorId).map((a) => a.value.trim().toLowerCase()),
  );
  known.add(author.displayName.trim().toLowerCase());
  const fresh = [
    ...new Set(input.nameVariants.map((v) => v.trim()).filter((v) => v !== "")),
  ].filter((v) => !known.has(v.toLowerCase()));
  if (fresh.length === 0) return replayed();
  const origin = `orcid:${input.orcid}`;
  return admit(
    input.root,
    "AA",
    DIR.authorAliases,
    "author-alias",
    (id, importId) =>
      fresh.map(
        (value) =>
          ({
            recordVersion: LIBRARY_RECORD_VERSION,
            id,
            authorId: input.authorId,
            value,
            origin,
            ts: input.ts,
            provenance: { importId, origin },
          }) satisfies AuthorAliasRecord,
      ),
    { route: "orcid-aliases", authorId: input.authorId, orcid: input.orcid, values: fresh },
    input.actor,
    input.ts,
    `ORCID aliases for ${input.authorId}`,
  );
}

// ---- #156: affiliations resolved to ROR

/** The key free-text affiliations are compared by. */
export const affiliationKey = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/** Record ROR candidates for a free-text affiliation. A proposal changes no table. */
export async function recordAffiliationProposal(input: {
  readonly root: string;
  readonly text: string;
  readonly candidates: readonly AffiliationCandidate[];
  readonly actor: Actor;
  readonly ts: string;
}): Promise<CurationOutcome> {
  if (input.text.trim() === "") return refused(["text is required"]);
  const { state } = loadCatalogState(input.root);
  const same = (state.affiliationProposals ?? []).find(
    (p) =>
      affiliationKey(p.text) === affiliationKey(input.text) &&
      canonicalJson(p.candidates as never) === canonicalJson(input.candidates as never),
  );
  if (same) return replayed(same.id);
  return admit(
    input.root,
    "AP",
    DIR.affiliationProposals,
    "affiliation-proposal",
    (id, importId) => [
      {
        recordVersion: LIBRARY_RECORD_VERSION,
        id,
        text: input.text.trim(),
        candidates: input.candidates,
        ts: input.ts,
        provenance: { importId, origin: "ror-affiliation" },
      } satisfies AffiliationProposalRecord,
    ],
    {
      route: "affiliation-proposal",
      text: affiliationKey(input.text),
      candidates: input.candidates,
    },
    input.actor,
    input.ts,
    `ROR candidates for "${input.text.trim()}"`,
  );
}

/** A person maps the proposal's text to one of its candidates, or to none (`ror: null`). */
export async function decideAffiliation(input: {
  readonly root: string;
  readonly proposalId: string;
  readonly ror: string | null;
  readonly approvedBy: string;
  readonly actor: Actor;
  readonly ts: string;
}): Promise<CurationOutcome> {
  const problems: string[] = [];
  needsName(input.approvedBy, problems);
  const { state } = loadCatalogState(input.root);
  const proposal = (state.affiliationProposals ?? []).find((p) => p.id === input.proposalId);
  if (!proposal) problems.push(`proposal ${input.proposalId} does not exist`);
  const chosen =
    input.ror === null ? undefined : proposal?.candidates.find((c) => c.ror === input.ror);
  if (proposal && input.ror !== null && !chosen)
    problems.push(`${input.ror} is not one of the proposal's candidates`);
  if (problems.length || !proposal) return refused(problems);
  return admit(
    input.root,
    "AFD",
    DIR.affiliationDecisions,
    "affiliation-decision",
    (id, importId) => [
      {
        recordVersion: LIBRARY_RECORD_VERSION,
        id,
        proposalId: proposal.id,
        text: proposal.text,
        ror: input.ror,
        ...(chosen
          ? { name: chosen.name, ...(chosen.country ? { country: chosen.country } : {}) }
          : {}),
        approvedBy: input.approvedBy.trim(),
        ts: input.ts,
        provenance: { importId, origin: `decide-affiliation:${proposal.id}` },
      } satisfies AffiliationDecisionRecord,
    ],
    { route: "decide-affiliation", proposalId: proposal.id, ror: input.ror, ts: input.ts },
    input.actor,
    input.ts,
    `affiliation "${proposal.text}" -> ${input.ror ?? "none"}`,
  );
}

/** The decision in force for each free-text affiliation: the latest per normalised text. */
export function affiliationDecisionsByText(
  state: CatalogState,
): ReadonlyMap<string, AffiliationDecisionRecord> {
  const map = new Map<string, AffiliationDecisionRecord>();
  for (const d of state.affiliationDecisions ?? []) map.set(affiliationKey(d.text), d);
  return map;
}
