import { groupKeywordsInLibrary, inferKeywordsInLibrary, sessionLibraryDefaults } from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const annotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/**
 * An agent may infer keywords from a source's metadata, and group a library's keywords into
 * preferred terms (ADR-0011 decision 4). Both only propose: nothing is accepted or bound.
 * The model recorded is the session's own, so the agent cannot claim another.
 */
export default function keywordInference(pi) {
  pi.registerTool({
    name: "keywords_infer_from_metadata",
    label: "Infer keywords from metadata",
    description:
      "Propose keywords that sources of this library do not declare, read from their title, abstract, venue or subjects. For each keyword give the field that supports it and a quote of the words in that field; a quote that is not there is refused. Offer an empty keywords list for a source you cannot say anything grounded about. A person decides every proposal; the source is never edited.",
    executionMode: "sequential",
    defaultActive: false,
    annotations,
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Workspace root; this session's project when omitted" },
        libraryRoot: { ...string, description: "Library directory; the project's only library when omitted" },
        items: {
          type: "array",
          minItems: 1,
          maxItems: 25,
          items: {
            type: "object",
            properties: {
              ref: { ...string, description: "Qualified ref (<library>:<source>)" },
              keywords: {
                type: "array",
                maxItems: 8,
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string", minLength: 1, maxLength: 120 },
                    field: { type: "string", enum: ["title", "abstract", "venue", "subjects"] },
                    quote: { type: "string", minLength: 1, maxLength: 300, description: "Words of that field that support the keyword" },
                  },
                  required: ["label", "field", "quote"],
                  additionalProperties: false,
                },
              },
            },
            required: ["ref", "keywords"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const filled = sessionLibraryDefaults(params, ctx?.cwd, { libraryRoot: true });
      const details = await inferKeywordsInLibrary(filled, { model: ctx?.model?.id });
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });

  pi.registerTool({
    name: "keywords_propose_groupings",
    label: "Propose preferred terms",
    description:
      "Propose preferred terms for this library: groups of keyword labels that name one concept. Judge each group in two orders (show one label first, then another) and report both answers as probes: same_concept, related_not_same, different or cannot_tell. Answers that change with the order are queued labelled unstable; say cannot_tell when you cannot tell. Every label must be a keyword the library prints. A person decides; nothing is bound.",
    executionMode: "sequential",
    defaultActive: false,
    annotations,
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Workspace root; this session's project when omitted" },
        libraryRoot: { ...string, description: "Library directory; the project's only library when omitted" },
        groups: {
          type: "array",
          minItems: 1,
          maxItems: 30,
          items: {
            type: "object",
            properties: {
              preferredLabel: { type: "string", minLength: 1, maxLength: 120 },
              labels: { type: "array", minItems: 2, maxItems: 12, items: { type: "string", minLength: 1, maxLength: 120 } },
              evidence: { type: "string", minLength: 1, maxLength: 600, description: "One sentence a person can check" },
              packet: { type: "string", enum: ["titles only", "with abstract"] },
              probes: {
                type: "array",
                minItems: 2,
                maxItems: 4,
                items: {
                  type: "object",
                  properties: {
                    shownFirst: { type: "string", minLength: 1 },
                    outcome: { type: "string", enum: ["same_concept", "related_not_same", "different", "cannot_tell"] },
                  },
                  required: ["shownFirst", "outcome"],
                  additionalProperties: false,
                },
              },
            },
            required: ["preferredLabel", "labels", "evidence", "packet", "probes"],
            additionalProperties: false,
          },
        },
      },
      required: ["groups"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const filled = sessionLibraryDefaults(params, ctx?.cwd, { libraryRoot: true });
      const details = await groupKeywordsInLibrary(filled, { model: ctx?.model?.id });
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
