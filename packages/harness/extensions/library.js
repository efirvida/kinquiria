import { LIBRARY_RESULT_LIMIT, queryLibrary } from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const location = {
  workspace: { ...string, description: "Explicit authorized local workspace root" },
  libraryRoot: { ...string, description: "Existing library directory (the one that contains library/) inside the workspace" },
};
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function tool(name, label, description, query, extra = {}, required = []) {
  return {
    name,
    label,
    description: `${description} Read-only: never writes, repairs or merges. Supply workspace and libraryRoot explicitly.`,
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations,
    parameters: { type: "object", properties: { ...location, ...extra }, required: ["workspace", "libraryRoot", ...required], additionalProperties: false },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const details = await queryLibrary(query, params);
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  };
}

/** Read-only views over a bibliographic library for the agent. Admission and merging are deliberately not offered. */
export default function library(pi) {
  pi.registerTool(tool("library_reference_tree", "Reference tree", "Walk stored references or citations of a source outward.", "reference_tree", {
    id: { ...string, description: "Source id" },
    direction: { type: "string", enum: ["references", "citations"] },
    maxDepth: { type: "integer", minimum: 1, maximum: 6 },
  }, ["id"]));
  pi.registerTool(tool("library_keyword_groups", "Keyword groups", `Group keyword labels that share a normal form (at most ${LIBRARY_RESULT_LIMIT} groups).`, "keyword_groups"));
  pi.registerTool(tool("library_author_proposals", "Author merge proposals", `List author records that may be the same person, with evidence (at most ${LIBRARY_RESULT_LIMIT}).`, "author_proposals"));
}
