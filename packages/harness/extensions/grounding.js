import { layoutRelative } from "@kinquiria/core";
import { memoryTools } from "./memory.js";
import { credentialsFile, envSetting, proposeChange, queryLedger, readFromLibrary, retrieveFromLibraryIndexed, searchProviders, workspaceRead, workspaceSearch, WORKSPACE_KINDS } from "../dist/index.js";
import { result } from "./_shared.js";

/**
 * The read-only grounding pack of a delegated code process (ADR-0013 decision 17, #186).
 * code_delegate binds it to the research workspace through KINQUIRIA_GROUNDING_* variables, so the
 * code process names no paths and cannot point the tools elsewhere. Nothing here writes to the
 * ledger, the library or the notes; propose_change records a proposal a person decides.
 */
const string = { type: "string", minLength: 1 };
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export default function grounding(pi) {
  const workspace = envSetting("GROUNDING_WORKSPACE");
  if (!workspace) return;
  const ledgerRoot = envSetting("GROUNDING_LEDGER");
  const libraryRoot = envSetting("GROUNDING_LIBRARY");
  const notesDir = envSetting("GROUNDING_NOTES");
  const proposalsRoot = envSetting("GROUNDING_PROPOSALS") || layoutRelative("proposals");
  const where = { workspace, ...(notesDir ? { notesDir } : {}), proposalsRoot, ...(ledgerRoot ? { ledgerRoot } : {}), ...(libraryRoot ? { libraryRoot } : {}) };
  const tool = (name, description, properties, required, run, annotations = readOnly) =>
    pi.registerTool({
      name, label: name, description, executionMode: "sequential", annotations,
      parameters: { type: "object", properties, required, additionalProperties: false },
      async execute(_id, params, signal) { signal?.throwIfAborted(); return result(await run(params)); },
    });
  const need = (value, what) => { if (!value) throw new Error(`the project has no ${what} bound to this code session`); return value; };

  tool("workspace_search", "Search the research project's notes, proposals, claims and references; one line per hit, never content.",
    { query: string, kinds: { type: "array", items: { type: "string", enum: WORKSPACE_KINDS } }, limit: { type: "integer", minimum: 1, maximum: 50 }, cursor: string }, ["query"],
    (p) => workspaceSearch({ ...where, ...p }));
  tool("workspace_read", "Read one research-project item under a token cap; returns `next` to continue a long item.",
    { id: string, part: string, maxTokens: { type: "integer", minimum: 50, maximum: 8000 } }, ["id"],
    (p) => workspaceRead({ ...where, ...p }));
  tool("library_retrieve", "Retrieve passages from the project's library, each with its source and locator. Matching is by words, not languages: pass the question as asked in query and its formulations in the languages the library holds in queries (libraryLanguages in the answer says which; at first assume English and the researcher's language). A hit with weak: true is a lead to check, not support; no_evidence is not evidence of absence: say it was not found in the project's sources.",
    { query: string, queries: { type: "array", items: string, maxItems: 5 }, languages: { type: "array", items: string, description: "Only sources in these languages: codes from the languages field of a previous answer" }, sourceIds: { type: "array", items: string }, limit: { type: "integer", minimum: 1, maximum: 50 }, cited: { type: "boolean", description: "Also return `cited`: works that the sources of the library cite about the query, for what the passages do not support." } }, ["query"],
    (p) => retrieveFromLibraryIndexed({ workspace, libraryRoot: need(libraryRoot, "library"), ...p }));
  tool("library_read", "Read the text of one source in order, by page or by section: whole paragraphs, where library_retrieve shows cut passages. `next` means that there is more: call again with it as `after`.",
    { sourceId: string, page: { type: "integer", minimum: 1 }, pages: { type: "integer", minimum: 1, maximum: 5 }, section: string, after: { type: "integer", minimum: 0 } }, ["sourceId"],
    (p) => readFromLibrary({ workspace, libraryRoot: need(libraryRoot, "library"), ...p }));
  tool("ledger_lineage", "Walk from a ledger claim to its evidence links and locators.",
    { id: string }, ["id"], (p) => queryLedger("lineage", { workspace, ledgerRoot: need(ledgerRoot, "ledger"), id: p.id }));
  tool("ledger_findings", "Review findings on a ledger subject (open, addressed, confirmed).",
    { id: string, kind: string, dimension: string }, ["id"], (p) => queryLedger("findings", { workspace, ledgerRoot: need(ledgerRoot, "ledger"), ...p }));
  tool("discovery_search", "Search literature providers with one boolean query; nothing is admitted to the library. requestBudget caps HTTP requests.",
    { query: string, limit: { type: "integer", minimum: 1, maximum: 100 }, requestBudget: { type: "integer", minimum: 1, maximum: 20 } }, ["query", "requestBudget"],
    (p) => searchProviders(p, { credentialsPath: credentialsFile(process.env), env: process.env }), { ...readOnly, openWorldHint: true });
  tool("propose_change", `Propose a change to a research-project file (for example a finding as a new note under ${layoutRelative("notes")}/). It changes nothing; a person decides.`,
    { target: string, change: { type: "object" }, rationale: { type: "string", maxLength: 2000 } }, ["target", "change"],
    ({ target, change, rationale }) => proposeChange({ workspace, proposalsRoot, target, change, rationale }, { author: { id: "agent:code-session", kind: "agent" } }),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
  // The research project's memory (ADR-0024), bound to the same workspace, never to the code repo.
  memoryTools(pi, () => workspace);
}
