/**
 * Agent access to library curation (#156, #157). Proposing and reading need no person:
 * proposals change nothing that counts. Every decision (accepting an equivalence, undoing a
 * concept, judging two authors, mapping an affiliation to ROR) needs a person, through the same
 * confirmation dialog as the other record-changing tools. ORCID aliases are additive and come
 * only from the author's own public record, so they need no dialog.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { personActorId } from "@kinquiria/core/person";
import {
  budgeted,
  fetchHttp,
  type HttpClient,
  lookupOrcidRecord,
  resolveAffiliationRor,
} from "@kinquiria/discovery";
import {
  addOrcidAliases,
  decideAffiliation,
  decideAuthors,
  decideEquivalence,
  type EquivalenceOrigin,
  type EquivalenceProposalView,
  equivalenceProposals,
  loadCatalogState,
  proposeEquivalence,
  recordAffiliationProposal,
  unbindConcept,
} from "@kinquiria/library";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { WRITE_ACTOR, type WriteContext } from "./write-tools.js";

interface Where {
  readonly workspace: string;
  readonly libraryRoot: string;
}
interface Http {
  readonly http?: HttpClient;
  readonly now?: () => Date;
}

const actor = (session?: string) => ({ id: WRITE_ACTOR, ...(session ? { session } : {}) });
const now = (c: { now?: () => Date }) => (c.now ?? (() => new Date()))().toISOString();

/** The library a request names; `reading` when nothing is written, so a tree that has not moved is not walked again. */
export function libraryRoot(request: Where, reading = false): string {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root, { reading });
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  return root;
}

function needPerson(context: WriteContext, what: string): void {
  if (!context.ui.hasUI)
    throw new Error(`${what} needs a person to confirm it; this session has no interactive user`);
}

function budget(requestBudget: number, http?: HttpClient): HttpClient {
  if (!Number.isInteger(requestBudget) || requestBudget < 1 || requestBudget > 2)
    throw new Error("requestBudget must be an integer from 1 to 2");
  return budgeted(http ?? fetchHttp({ userAgent: "kinquiria research harness" }), requestBudget);
}

// ---- keyword equivalences and concepts (#157)

export async function proposeKeywordEquivalence(
  request: Where & {
    readonly preferredLabel: string;
    readonly labelIds: readonly string[];
    readonly origin: EquivalenceOrigin;
  },
  context: { readonly now?: () => Date; readonly session?: string } = {},
): Promise<{
  status: "proposed" | "unchanged" | "rejected";
  id?: string;
  problems: readonly string[];
}> {
  const out = await proposeEquivalence({
    root: libraryRoot(request),
    preferredLabel: request.preferredLabel,
    labelIds: request.labelIds,
    origin: request.origin,
    actor: actor(context.session),
    ts: now(context),
  });
  return {
    status: !out.accepted ? "rejected" : out.replay ? "unchanged" : "proposed",
    ...(out.id ? { id: out.id } : {}),
    problems: out.problems,
  };
}

export function readEquivalenceQueue(
  request: Where & { readonly status?: EquivalenceProposalView["status"] },
): { proposals: readonly EquivalenceProposalView[] } {
  const all = equivalenceProposals(libraryRoot(request, true));
  return { proposals: request.status ? all.filter((v) => v.status === request.status) : all };
}

export async function decideKeywordEquivalence(
  request: Where & { readonly proposalId: string; readonly decision: "accept" | "reject" },
  context: WriteContext,
): Promise<{
  status: "accepted" | "rejected" | "declined" | "refused";
  problems: readonly string[];
}> {
  needPerson(context, "deciding a keyword equivalence");
  const root = libraryRoot(request);
  const view = equivalenceProposals(root).find((v) => v.proposal.id === request.proposalId);
  if (!view)
    return { status: "refused", problems: [`proposal ${request.proposalId} does not exist`] };
  const labels = new Map(loadCatalogState(root).state.keywordLabels.map((l) => [l.id, l.label]));
  const message = [
    `${request.decision === "accept" ? "Treat" : "Do not treat"} these labels as one concept, "${view.proposal.preferredLabel}":`,
    ...view.proposal.labelIds.map((id) => `  ${id}: ${labels.get(id) ?? "(unknown)"}`),
    `Proposed by ${view.proposal.origin.kind}${view.proposal.origin.vocabulary ? ` (${view.proposal.origin.vocabulary})` : ""}. Recorded with your approval.`,
  ].join("\n");
  const title =
    request.decision === "accept"
      ? "Accept a keyword equivalence?"
      : "Reject a keyword equivalence?";
  if (!(await context.ui.confirm(title, message))) return { status: "declined", problems: [] };
  const out = await decideEquivalence({
    root,
    proposalId: request.proposalId,
    decision: request.decision,
    approvedBy: personActorId(),
    actor: actor(context.session),
    ts: now(context),
  });
  return {
    status: !out.accepted ? "refused" : request.decision === "accept" ? "accepted" : "rejected",
    problems: out.problems,
  };
}

export async function unbindKeywordConcept(
  request: Where & { readonly conceptId: string; readonly labelIds?: readonly string[] },
  context: WriteContext,
): Promise<{ status: "unbound" | "declined" | "refused"; problems: readonly string[] }> {
  needPerson(context, "undoing a concept binding");
  const root = libraryRoot(request);
  const { state } = loadCatalogState(root);
  const concept = state.concepts.find((c) => c.id === request.conceptId);
  if (!concept)
    return { status: "refused", problems: [`concept ${request.conceptId} is not in force`] };
  const labels = new Map(state.keywordLabels.map((l) => [l.id, l.label]));
  const removed = request.labelIds ?? concept.equivalences.map((e) => e.labelId);
  const message = [
    request.labelIds
      ? `Remove these labels from the concept "${concept.preferredLabel}":`
      : `Undo the concept "${concept.preferredLabel}" entirely:`,
    ...removed.map((id) => `  ${id}: ${labels.get(id) ?? "(unknown)"}`),
    "The original binding stays in the history. Recorded with your approval.",
  ].join("\n");
  if (!(await context.ui.confirm("Undo a concept binding?", message)))
    return { status: "declined", problems: [] };
  const out = await unbindConcept({
    root,
    conceptId: request.conceptId,
    ...(request.labelIds ? { labelIds: request.labelIds } : {}),
    approvedBy: personActorId(),
    actor: actor(context.session),
    ts: now(context),
  });
  return { status: out.accepted ? "unbound" : "refused", problems: out.problems };
}

// ---- authors (#156)

export async function decideAuthorPair(
  request: Where & {
    readonly authorIds: readonly [string, string];
    readonly decision: "same-person" | "different-people";
  },
  context: WriteContext,
): Promise<{
  status: "decided" | "unchanged" | "declined" | "refused";
  problems: readonly string[];
}> {
  needPerson(context, "deciding about two authors");
  const root = libraryRoot(request);
  const { state } = loadCatalogState(root);
  const describe = (id: string) => {
    const a = state.authors.find((x) => x.id === id);
    return a
      ? `${id}: ${a.displayName}${a.orcids.length ? ` (ORCID ${a.orcids.map((o) => o.value).join(", ")})` : ""}`
      : `${id} (unknown)`;
  };
  const message = [
    `Record that these are ${request.decision === "same-person" ? "the same person" : "different people"}:`,
    `  ${describe(request.authorIds[0])}`,
    `  ${describe(request.authorIds[1])}`,
    "A later decision can reverse this; both stay in the history. Recorded with your approval.",
  ].join("\n");
  if (!(await context.ui.confirm("Decide about two authors?", message)))
    return { status: "declined", problems: [] };
  const out = await decideAuthors({
    root,
    authorIds: request.authorIds,
    decision: request.decision,
    approvedBy: personActorId(),
    actor: actor(context.session),
    ts: now(context),
  });
  return {
    status: !out.accepted ? "refused" : out.replay ? "unchanged" : "decided",
    problems: out.problems,
  };
}

export async function addAuthorOrcidAliases(
  request: Where & { readonly authorId: string; readonly requestBudget: number },
  context: Http & { readonly session?: string } = {},
): Promise<{
  status: "added" | "unchanged" | "refused" | "unavailable";
  problems: readonly string[];
}> {
  const root = libraryRoot(request);
  const author = loadCatalogState(root).state.authors.find((a) => a.id === request.authorId);
  const orcid = author?.orcids[0]?.value;
  if (!author || orcid === undefined)
    return {
      status: "refused",
      problems: [
        `author ${request.authorId} has no ORCID on its record; aliases come only from the author's own ORCID record`,
      ],
    };
  const record = await lookupOrcidRecord(orcid, budget(request.requestBudget, context.http));
  if (record.status !== "found")
    return { status: "unavailable", problems: [`ORCID record ${orcid}: ${record.status}`] };
  const out = await addOrcidAliases({
    root,
    authorId: request.authorId,
    orcid,
    nameVariants: [...(record.displayName ? [record.displayName] : []), ...record.otherNames],
    actor: actor(context.session),
    ts: now(context),
  });
  return {
    status: !out.accepted ? "refused" : out.replay ? "unchanged" : "added",
    problems: out.problems,
  };
}

// ---- affiliations (#156)

export async function resolveAffiliation(
  request: Where & { readonly text: string; readonly requestBudget: number },
  context: Http & { readonly session?: string } = {},
): Promise<{
  status: "proposed" | "unchanged" | "not_found" | "unavailable" | "refused";
  id?: string;
  problems: readonly string[];
}> {
  const root = libraryRoot(request);
  const found = await resolveAffiliationRor(
    request.text,
    budget(request.requestBudget, context.http),
  );
  if (found.status === "not_found") return { status: "not_found", problems: [] };
  if (found.status !== "found")
    return {
      status: "unavailable",
      problems: [`ROR: ${found.status}${"message" in found ? ` ${found.message}` : ""}`],
    };
  const out = await recordAffiliationProposal({
    root,
    text: request.text,
    candidates: found.candidates,
    actor: actor(context.session),
    ts: now(context),
  });
  return {
    status: !out.accepted ? "refused" : out.replay ? "unchanged" : "proposed",
    ...(out.id ? { id: out.id } : {}),
    problems: out.problems,
  };
}

export async function decideAffiliationTool(
  request: Where & { readonly proposalId: string; readonly ror: string | null },
  context: WriteContext,
): Promise<{ status: "decided" | "declined" | "refused"; problems: readonly string[] }> {
  needPerson(context, "mapping an affiliation to an organisation");
  const root = libraryRoot(request);
  const proposal = loadCatalogState(root).state.affiliationProposals?.find(
    (p) => p.id === request.proposalId,
  );
  if (!proposal)
    return { status: "refused", problems: [`proposal ${request.proposalId} does not exist`] };
  const chosen = proposal.candidates.find((c) => c.ror === request.ror);
  const message = [
    `Affiliation as written: "${proposal.text}"`,
    request.ror === null
      ? "Map it to no organisation."
      : `Map it to ${chosen?.name ?? request.ror} (ROR ${request.ror}${chosen?.country ? `, ${chosen.country}` : ""}).`,
    "Institution and country tables will use this. Recorded with your approval.",
  ].join("\n");
  if (!(await context.ui.confirm("Map an affiliation to ROR?", message)))
    return { status: "declined", problems: [] };
  const out = await decideAffiliation({
    root,
    proposalId: request.proposalId,
    ror: request.ror,
    approvedBy: personActorId(),
    actor: actor(context.session),
    ts: now(context),
  });
  return { status: out.accepted ? "decided" : "refused", problems: out.problems };
}
