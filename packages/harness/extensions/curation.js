import {
  addAuthorOrcidAliases,
  decideAffiliationTool,
  decideAuthorPair,
  decideKeywordEquivalence,
  proposeKeywordEquivalence,
  readEquivalenceQueue,
  resolveAffiliation,
  unbindKeywordConcept,
} from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const id = { type: "string", pattern: "^[A-Z][A-Z0-9-]*-[0-9]{4,}$" };
const where = {
  workspace: { ...string, description: "Explicit authorized local workspace root" },
  libraryRoot: { ...string, description: "Existing library directory inside the workspace" },
};
const result = (details) => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });
const dialog = (ctx, signal) => ({ hasUI: Boolean(ctx?.hasUI), confirm: (title, message) => ctx.ui.confirm(title, message, { signal }) });
const session = (ctx) => ctx?.sessionManager?.getSessionId?.();
const budget = { type: "integer", minimum: 1, maximum: 2, description: "Most HTTP requests the lookup may make" };

function register(pi, name, label, description, properties, required, { readOnly = false, destructive = false, person = false, network = false }, run) {
  pi.registerTool({
    name,
    label,
    description: person ? `${description} A dialog asks a person to confirm; without an interactive session this refuses.` : description,
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    ...(readOnly && { exposure: "deferred" }), // read-only: callable through capability_call without being declared
    annotations: { readOnlyHint: readOnly, destructiveHint: destructive, idempotentHint: true, openWorldHint: network },
    parameters: { type: "object", properties: { ...where, ...properties }, required: ["workspace", "libraryRoot", ...required], additionalProperties: false },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      return result(await run(params, ctx, signal));
    },
  });
}

/** Library curation (#156, #157): propose and read freely; a person decides. */
export default function curation(pi) {
  register(pi, "library_propose_equivalence", "Propose a keyword equivalence",
    "Queue a proposal that several keyword labels are one concept, with where the proposal came from (a controlled vocabulary, the agent, or a deterministic candidate). It binds nothing; a person decides later. Labels already bound to a concept are refused.",
    { preferredLabel: string, labelIds: { type: "array", items: id, minItems: 2, uniqueItems: true }, origin: { type: "object", properties: { kind: { type: "string", enum: ["vocabulary", "agent", "candidate"] }, vocabulary: string, procedure: string }, required: ["kind"], additionalProperties: false } },
    ["preferredLabel", "labelIds", "origin"], {}, (p, ctx) => proposeKeywordEquivalence(p, { session: session(ctx) }));
  register(pi, "library_equivalence_queue", "Keyword equivalence queue",
    "List proposed keyword equivalences with their status (pending, accepted, rejected). Read-only.",
    { status: { type: "string", enum: ["pending", "accepted", "rejected"] } }, [], { readOnly: true }, (p) => readEquivalenceQueue(p));
  register(pi, "library_decide_equivalence", "Decide a keyword equivalence",
    "Accept (binding the labels into one concept) or reject a queued equivalence.",
    { proposalId: id, decision: { type: "string", enum: ["accept", "reject"] } }, ["proposalId", "decision"], { person: true },
    (p, ctx, signal) => decideKeywordEquivalence(p, { ui: dialog(ctx, signal), session: session(ctx) }));
  register(pi, "library_unbind_concept", "Undo a concept binding",
    "Undo a concept binding, wholly or for some labels. The original binding stays in the history.",
    { conceptId: id, labelIds: { type: "array", items: id, minItems: 1, uniqueItems: true } }, ["conceptId"], { destructive: true, person: true },
    (p, ctx, signal) => unbindKeywordConcept(p, { ui: dialog(ctx, signal), session: session(ctx) }));
  register(pi, "library_decide_authors", "Decide about two authors",
    "Record whether two author records are the same person or different people. The latest decision for a pair is in force; earlier ones stay in the history. Use library_author_proposals for candidates; a shared name is never evidence alone.",
    { authorIds: { type: "array", items: id, minItems: 2, maxItems: 2, uniqueItems: true }, decision: { type: "string", enum: ["same-person", "different-people"] } }, ["authorIds", "decision"], { person: true },
    (p, ctx, signal) => decideAuthorPair(p, { ui: dialog(ctx, signal), session: session(ctx) }));
  register(pi, "library_add_orcid_aliases", "Add ORCID name variants",
    "Read the public ORCID record of an author whose record already holds an ORCID, and add its name variants as documented aliases with their origin. Additive and attributed; needs network access to pub.orcid.org.",
    { authorId: id, requestBudget: budget }, ["authorId", "requestBudget"], { network: true }, (p, ctx) => addAuthorOrcidAliases(p, { session: session(ctx) }));
  register(pi, "library_resolve_affiliation", "Find ROR candidates for an affiliation",
    "Ask ROR (api.ror.org, no key) which organisations a free-text affiliation may name, and record the candidates as a proposal. Changes no table; a person picks one later.",
    { text: string, requestBudget: budget }, ["text", "requestBudget"], { network: true }, (p, ctx) => resolveAffiliation(p, { session: session(ctx) }));
  register(pi, "library_decide_affiliation", "Map an affiliation to ROR",
    "Map a proposal's free-text affiliation to one of its ROR candidates, or to none (ror null). Institution and country tables then use it.",
    { proposalId: id, ror: { type: ["string", "null"] } }, ["proposalId", "ror"], { person: true },
    (p, ctx, signal) => decideAffiliationTool(p, { ui: dialog(ctx, signal), session: session(ctx) }));
}
