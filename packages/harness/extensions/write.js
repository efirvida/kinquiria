import { bindKeywordConcept, importRun, promoteDraft, retractSource } from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const where = (key, what) => ({
  workspace: { ...string, description: "Explicit authorized local workspace root" },
  [key]: { ...string, description: what },
});
const result = (details) => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });
const dialog = (ctx, signal) => ({
  hasUI: Boolean(ctx?.hasUI),
  confirm: (title, message) => ctx.ui.confirm(title, message, { signal }),
});

/**
 * Writes to the research record. Changing the scientific record needs a person to confirm; the
 * agent can ask, it cannot decide. Importing into the library is additive and attributed.
 */
export default function write(pi) {
  pi.registerTool({
    name: "ledger_promote_draft",
    label: "Promote a draft claim",
    description:
      "Ask a person to promote a staged draft claim into the ledger, using the draft's own passing mechanical locator check. A dialog shows the claim, the source and the check; the person confirms or declines. Without an interactive session this refuses. Promotion records the claim, its evidence link and the check; it does not assess whether the source supports the claim.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: { ...where("ledgerRoot", "Existing ledger directory inside the workspace"), draftId: { ...string, description: "Draft claim id" } },
      required: ["workspace", "ledgerRoot", "draftId"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      return result(await promoteDraft(params, { ui: dialog(ctx, signal), session: ctx?.sessionManager?.getSessionId?.() }));
    },
  });
  pi.registerTool({
    name: "ledger_retract_source",
    label: "Retract a source",
    description:
      "Ask a person to record that a source was withdrawn. A dialog shows the reason and how many claims, artifacts and questions will need reassessment; the person confirms or declines. Without an interactive session this refuses. Dependents are marked stale, not false; no file is changed.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: { ...where("ledgerRoot", "Existing ledger directory inside the workspace"), sourceId: { ...string, description: "Source id" }, reason: { ...string, description: "Why it was withdrawn" } },
      required: ["workspace", "ledgerRoot", "sourceId", "reason"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      return result(await retractSource(params, { ui: dialog(ctx, signal) }));
    },
  });
  pi.registerTool({
    name: "library_import_run",
    label: "Import a saved search into the library",
    description:
      "Ask a person to confirm, then admit the results of a search saved with discovery_search (savePath) into a bibliographic library through the one ingestion path: normalize, resolve, admit. A dialog shows how many entries and from which saved run; the person confirms or declines. Without an interactive session this refuses. This imports every entry of the run without regard to relevance; to import only the works judged relevant, use discover_import. Additive and idempotent: repeating it adds no sources, and a result that may duplicate an existing source stays pending for a person to decide. Attributed to agent:harness. Returns counts per payload, never the records. Creates the library if the directory has none.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: { ...where("libraryRoot", "Library directory inside the workspace"), runPath: { ...string, description: "Saved discovery run, a JSON file inside the workspace" } },
      required: ["workspace", "libraryRoot", "runPath"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      return result(await importRun(params, { ui: dialog(ctx, signal) }));
    },
  });
  pi.registerTool({
    name: "library_bind_concept",
    label: "Bind keywords into a concept",
    description:
      "Ask a person to treat several keyword labels as one concept (for example FEM and finite element method), which no spelling normalisation can join. A dialog shows the labels and the concept; the person confirms or declines. Without an interactive session this refuses. A label can belong to only one concept; concepts never merge silently. Get label ids from library_keyword_groups.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        ...where("libraryRoot", "Existing library directory inside the workspace"),
        preferredLabel: { ...string, description: "The concept's name" },
        labelIds: { type: "array", items: string, minItems: 2, uniqueItems: true, description: "Keyword label ids, for example K-0001" },
      },
      required: ["workspace", "libraryRoot", "preferredLabel", "labelIds"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      return result(await bindKeywordConcept(params, { ui: dialog(ctx, signal) }));
    },
  });
}
