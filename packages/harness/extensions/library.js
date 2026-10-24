import { LIBRARY_RESULT_LIMIT, listCandidates, queryLibrary, retrieveFromLibrary } from "../dist/index.js";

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
  pi.registerTool(tool("library_keyword_candidates", "Keyword candidates", "Propose keyword candidates for a person, never labels or concepts. Uses source titles and declared keyword labels; abstracts are not stored in the library.", "keyword_candidates", {
    maxCandidates: { type: "integer", minimum: 1, maximum: 100 },
  }));
  pi.registerTool(tool("library_bibliometrics", "Bibliometric tables", "Return bibliometric counts with denominators, not statistics about the field; only as complete as the records.", "bibliometrics", {
    top: { type: "integer", minimum: 1, maximum: 50 },
  }));
  pi.registerTool({
    name: "library_retrieve",
    label: "Retrieve passages",
    description:
      "Find passages in the full texts stored in a library (HTML, JATS or PDF text), by keyword match. Every hit names its source, the stored text asset and a character range into it, and is the verbatim block that matched. No match is no_evidence, never a guess; sources with no stored text are listed as degraded. A hit shows that text exists and where; it does not show the text supports anything. Read-only; rebuilds a lexical index on each call.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations,
    parameters: {
      type: "object",
      properties: {
        ...location,
        query: { ...string, description: "Words to find; punctuation is not search syntax" },
        sourceIds: { type: "array", items: string, uniqueItems: true, description: "Restrict to these sources" },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
      required: ["workspace", "libraryRoot", "query"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const details = await retrieveFromLibrary(params);
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
  pi.registerTool({
    name: "library_candidates",
    label: "Candidates for further reading",
    description:
      "List the references of the library's sources that are not sources themselves and carry a DOI: the candidates for further reading, each once, with the reference text as written. Ordered by how many distinct library sources cite them (descending, then DOI ascending), with the source ids and count. Search imports are admitted without a relevance judgement: this counts library sources, not sources a person judged relevant; a future relevance record would enable that distinction. Also counts the references that have no identifier and cannot be followed. Being listed does not make a candidate relevant. Read-only; use library_accept_candidate to take one in, after a person decides.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations,
    parameters: {
      type: "object",
      properties: { ...location, limit: { type: "integer", minimum: 1, maximum: 200 } },
      required: ["workspace", "libraryRoot"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const details = await listCandidates(params);
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
