import { decideProposal, listProposals, proposeChange } from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const where = {
  workspace: { ...string, description: "Explicit authorized local workspace root" },
  proposalsRoot: { ...string, description: "Workspace-relative directory where proposals are recorded, for example research/proposals" },
};
const result = (details) => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });
const dialog = (ctx, signal) => ({
  hasUI: Boolean(ctx?.hasUI),
  confirm: (title, message) => ctx.ui.confirm(title, message, { signal }),
});
const change = {
  type: "object",
  oneOf: [
    {
      properties: {
        type: { const: "replace" },
        quote: { ...string, description: "Exact text to replace" },
        prefix: { type: "string", description: "Text right before the quote, so it occurs once" },
        suffix: { type: "string", description: "Text right after the quote, so it occurs once" },
        replacement: { type: "string" },
      },
      required: ["type", "quote", "prefix", "suffix", "replacement"],
      additionalProperties: false,
    },
    {
      properties: { type: { const: "create" }, content: { type: "string" } },
      required: ["type", "content"],
      additionalProperties: false,
    },
  ],
};

/** Agent writes are proposals (ADR-0013 decision 4): the agent proposes, a person decides. */
export default function proposals(pi) {
  pi.registerTool({
    name: "propose_change",
    label: "Propose a change",
    description:
      "Record a proposed change to a workspace file (a note or a manuscript): a replacement of a quoted passage, or a new file. It changes no file. It records the revision of the target and of every file listed in alsoRead, so the proposal goes stale if any of them changes before a person decides.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        ...where,
        target: { ...string, description: "Workspace-relative path of the file to change" },
        change,
        alsoRead: { type: "array", items: string, maxItems: 50, description: "Other files the proposal is based on" },
        rationale: { type: "string", maxLength: 2000 },
      },
      required: ["workspace", "proposalsRoot", "target", "change"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      // Only these: `asked` opens a blocked change, and here nobody can verify that a person said it (ADR-0034).
      const { workspace, proposalsRoot, target, change, alsoRead, rationale } = params;
      return result(await proposeChange({ workspace, proposalsRoot, target, change, alsoRead, rationale }));
    },
  });
  pi.registerTool({
    name: "proposal_list",
    label: "List proposals",
    description: "List recorded proposals with their status (pending, accepted, rejected, stale) and, for pending ones, whether their inputs changed. Read-only.",
    executionMode: "sequential",
    defaultActive: false,
    exposure: "deferred", // read-only: callable through capability_call without being declared
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: { ...where, status: { type: "string", enum: ["pending", "accepted", "rejected", "stale"] } },
      required: ["workspace", "proposalsRoot"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      return result(await listProposals(params));
    },
  });
  pi.registerTool({
    name: "proposal_decide",
    label: "Decide a proposal",
    description:
      "Ask a person to accept or reject a proposal. Accept applies the change only if every file it read still has its recorded revision; otherwise the proposal is recorded as stale and nothing is applied. Without an interactive session this refuses.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        ...where,
        proposalId: { ...string },
        decision: { type: "string", enum: ["accept", "reject"] },
        reason: { type: "string", maxLength: 2000 },
      },
      required: ["workspace", "proposalsRoot", "proposalId", "decision"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      return result(await decideProposal(params, { ui: dialog(ctx, signal) }));
    },
  });
}
