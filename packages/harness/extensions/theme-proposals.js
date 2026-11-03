import { proposeThemesInLibrary, sessionLibraryDefaults } from "../dist/index.js";

const string = { type: "string", minLength: 1 };

/**
 * An agent may propose new themes for a library's taxonomy (spec L79). It only proposes: no theme
 * is saved, a person does that. The model recorded is the session's own, so the agent cannot claim another.
 */
export default function themeProposals(pi) {
  pi.registerTool({
    name: "taxonomy_propose_themes",
    label: "Propose themes",
    description:
      "Propose new themes for this library's taxonomy that its current themes do not have. For each give the name, the parent theme id if it nests under one, a definition, the library keywords it includes (each must be a keyword the library prints), a rationale, and evidence: quotes of the words in a source's title, abstract, venue or subjects that show it. A quote that is not there is refused, and so is a name a theme or a proposal already has. Offer an empty list when you cannot say anything grounded. A person saves every theme; nothing is saved here.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Workspace root; this session's project when omitted" },
        libraryRoot: { ...string, description: "Library directory; the project's only library when omitted" },
        proposals: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: {
              name: { type: "string", minLength: 1, maxLength: 120 },
              parentThemeId: { type: ["string", "null"], description: "Id of an existing theme, or null for a top-level theme" },
              definition: { type: "string", minLength: 1, maxLength: 600 },
              includes: { type: "array", minItems: 1, maxItems: 40, items: { type: "string", minLength: 1, maxLength: 120 } },
              excludes: { type: "array", maxItems: 40, items: { type: "string", minLength: 1, maxLength: 120 } },
              rationale: { type: "string", minLength: 1, maxLength: 600, description: "One sentence a person can check" },
              evidence: {
                type: "array",
                minItems: 1,
                maxItems: 6,
                items: {
                  type: "object",
                  properties: {
                    ref: { ...string, description: "Qualified ref (<library>:<source>)" },
                    field: { type: "string", enum: ["title", "abstract", "venue", "subjects"] },
                    quote: { type: "string", minLength: 1, maxLength: 300, description: "Words of that field that support the theme" },
                  },
                  required: ["ref", "field", "quote"],
                  additionalProperties: false,
                },
              },
            },
            required: ["name", "definition", "includes", "rationale", "evidence"],
            additionalProperties: false,
          },
        },
      },
      required: ["proposals"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const filled = sessionLibraryDefaults(params, ctx?.cwd, { libraryRoot: true });
      const details = await proposeThemesInLibrary(filled, { model: ctx?.model?.id });
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
