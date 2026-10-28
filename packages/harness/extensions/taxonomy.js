import { approveTaxonomyVersion, proposeTaxonomyVersion, readTaxonomies } from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const where = {
  workspace: { ...string, description: "Explicit authorized local workspace root" },
  libraryRoot: { ...string, description: "Existing library directory inside the workspace" },
};
const result = (details) => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });
const dialog = (ctx, signal) => ({
  hasUI: Boolean(ctx?.hasUI),
  confirm: (title, message) => ctx.ui.confirm(title, message, { signal }),
});
const theme = {
  type: "object",
  properties: {
    id: { type: "string", pattern: "^[a-z0-9][a-z0-9_-]{0,63}$" },
    label: string,
    definition: string,
    includes: { type: "array", items: string, maxItems: 50 },
    excludes: { type: "array", items: string, maxItems: 50 },
    parentId: string,
  },
  required: ["id", "label", "definition"],
  additionalProperties: false,
};

/** Theme taxonomies (#174): read and propose freely; a person approves. */
export default function taxonomy(pi) {
  pi.registerTool({
    name: "library_taxonomy",
    label: "Theme taxonomies",
    description: "List the versions of the library's theme taxonomies with their status (pending or approved) and, for one taxonomy, the current approved version. Read-only.",
    executionMode: "sequential",
    defaultActive: false,
    exposure: "deferred", // read-only: callable through capability_call without being declared
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: { type: "object", properties: { ...where, taxonomyId: string }, required: ["workspace", "libraryRoot"], additionalProperties: false },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      return result(readTaxonomies(params));
    },
  });
  pi.registerTool({
    name: "library_propose_taxonomy",
    label: "Propose a taxonomy version",
    description:
      "Propose a new version of a theme taxonomy: each theme with a definition, what it includes and excludes, and an optional parent. The reserved routes none, other and unclear are added automatically and cannot be defined here. The version stays pending until a person approves it; proposing the same themes again changes nothing.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        ...where,
        taxonomyId: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,63}$" },
        themes: { type: "array", items: theme, minItems: 1, maxItems: 497 },
        origin: {
          type: "object",
          properties: { kind: { type: "string", enum: ["agent", "vocabulary"] }, vocabulary: string, vocabularyVersion: string },
          required: ["kind"],
          additionalProperties: false,
        },
      },
      required: ["workspace", "libraryRoot", "taxonomyId", "themes", "origin"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      return result(await proposeTaxonomyVersion(params, { session: ctx?.sessionManager?.getSessionId?.() }));
    },
  });
  pi.registerTool({
    name: "library_approve_taxonomy",
    label: "Approve a taxonomy version",
    description: "Ask a person to approve one taxonomy version. A dialog shows every theme; the person confirms or declines. Without an interactive session this refuses.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    parameters: { type: "object", properties: { ...where, taxonomyVersionId: string }, required: ["workspace", "libraryRoot", "taxonomyVersionId"], additionalProperties: false },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      return result(await approveTaxonomyVersion(params, { ui: dialog(ctx, signal) }));
    },
  });
}
