import { suggestNoteTags } from "../dist/index.js";

const string = { type: "string", minLength: 1 };

/** An agent may suggest tags for a note (ADR-0030 decision 9). The note is not written: a person accepts each tag. */
export default function noteTags(pi) {
  pi.registerTool({
    name: "note_suggest_tags",
    label: "Suggest tags for a note",
    description:
      "Suggest tags for one note of this project, after reading it. Prefer the project's keywords and themes, spelled as they are; at most 5. Nothing is written in the note: the person accepts or rejects each tag. A tag the note has, or one the person rejected for it, is refused.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Workspace root; this session's project when omitted" },
        note: { ...string, description: "The id of the note as workspace_search gives it (note:<name>)" },
        tags: {
          type: "array",
          minItems: 1,
          maxItems: 5,
          items: {
            type: "object",
            properties: {
              label: { type: "string", minLength: 1, maxLength: 60 },
              reason: { type: "string", maxLength: 300, description: "One sentence a person can check" },
            },
            required: ["label"],
            additionalProperties: false,
          },
        },
      },
      required: ["note", "tags"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const workspace = params.workspace ?? ctx?.cwd;
      if (typeof workspace !== "string") throw new Error("workspace: give the workspace root");
      const details = suggestNoteTags(workspace, {
        note: params.note,
        tags: params.tags,
        model: ctx?.model?.id ?? "",
        ts: new Date().toISOString(),
      });
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
