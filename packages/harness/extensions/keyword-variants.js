import { proposeVariantsInLibrary, sessionLibraryDefaults } from "../dist/index.js";

const string = { type: "string", minLength: 1 };

/**
 * An agent may suggest that keyword forms of the library are one concept (ADR-0011 decision 4).
 * The suggestion is a pending proposal in the review queue; only a person's acceptance binds.
 * The model recorded is the session's own, so the agent cannot claim another.
 */
export default function keywordVariants(pi) {
  pi.registerTool({
    name: "keywords_propose_variants",
    label: "Propose keyword variants",
    description:
      "Record that two or more keyword labels of this library are the same concept, as a pending proposal for a person to review. Every label must be a keyword some source of the library prints. Give the sentence a person can judge by, what you read (packet: titles only, or with abstract) and the sources that show it. It binds nothing; proposing a set that was already proposed returns the existing proposal.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Workspace root; this session's project when omitted" },
        libraryRoot: { ...string, description: "Library directory; the project's only library when omitted" },
        labels: { type: "array", minItems: 2, maxItems: 12, items: { type: "string", minLength: 1, maxLength: 120 }, description: "Keyword labels as printed in the library" },
        preferredLabel: { type: "string", minLength: 1, maxLength: 120, description: "The label the concept would carry; the most used one when omitted" },
        evidence: { type: "string", minLength: 1, maxLength: 600, description: "One sentence: why these are one concept, from what you read" },
        packet: { type: "string", enum: ["titles only", "with abstract"], description: "What you read before deciding" },
        refs: { type: "array", maxItems: 5, items: string, description: "Qualified refs (<library>:<source>) of the sources that show it" },
      },
      required: ["labels", "evidence", "packet"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const filled = sessionLibraryDefaults(params, ctx?.cwd, { libraryRoot: true });
      const details = await proposeVariantsInLibrary(filled, { model: ctx?.model?.id });
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
