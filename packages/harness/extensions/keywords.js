import { addProjectKeywords, validateProjectKeywordLabel } from "../dist/index.js";

/** Choosing labels is person-owned, even when the agent proposes them. */
export default function keywords(pi) {
  pi.registerTool({
    name: "keywords_propose",
    label: "Propose project keywords",
    description: "Add chosen labels to the project's keyword base only after a person confirms the list. Without an interactive UI this refuses. Does not canonicalise, merge or organise vocabulary concepts.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        workspace: { type: "string", minLength: 1, description: "Explicit authorized workspace root" },
        labels: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", properties: {
          label: { type: "string", minLength: 1, maxLength: 120 },
          from: { type: "object", properties: { library: { type: "string" }, sourceId: { type: "string" }, workKey: { type: "string" } }, additionalProperties: false },
        }, required: ["label"], additionalProperties: false } },
      }, required: ["workspace", "labels"], additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      if (!ctx?.hasUI) throw new Error("choosing project keywords needs a person to confirm it; this session has no interactive user");
      if (!Array.isArray(params.labels) || params.labels.length < 1 || params.labels.length > 100) throw new Error("labels must contain 1 to 100 entries");
      for (const { label } of params.labels) validateProjectKeywordLabel(label);
      const approved = await ctx.ui.confirm("Add to project keywords?", params.labels.map(({ label }) => `  ${label.trim()}`).join("\n"), { signal });
      signal?.throwIfAborted();
      const details = approved
        ? { status: "added", ...await addProjectKeywords(params.workspace, params.labels, "agent", new Date().toISOString()) }
        : { status: "declined" };
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
