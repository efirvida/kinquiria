import { importFolder, LIBRARY_RESULT_LIMIT, listCandidates, queryLibrary, retrieveFromLibrary } from "../dist/index.js";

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

/** Library queries and additive folder admission; merging is never offered. */
export default function library(pi) {
  pi.registerTool({
    name: "library_import_folder",
    label: "Import PDF folder",
    description: "WRITE: recursively import local PDFs through normalize, resolve and admit, then attach PDFs and extract text. Additive and attributed to agent:harness; like library_import_run, needs no confirmation. Known content hashes are skipped; possible duplicates stay ambiguous, never silently merged. Unidentified files are admitted by filename with an explicit unidentified note retained in the import. Uses local GROBID when available and Poppler otherwise; requestBudget limits Crossref lookups (0 is offline). UI not implemented. Paths must remain inside the authorized workspace.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    parameters: {
      type: "object",
      properties: {
        ...location,
        folder: { ...string, description: "Folder of PDFs inside workspace, recursively scanned without symlinks" },
        requestBudget: { type: "integer", minimum: 0, maximum: 300, description: "Shared Crossref request budget; 0 disables DOI lookup" },
      },
      required: ["workspace", "libraryRoot", "folder", "requestBudget"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const details = await importFolder(params);
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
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
  const networkOptions = {
    kind: { type: "string", enum: ["coauthorship", "keyword-cooccurrence", "citation", "cocitation", "bibliographic-coupling"], description: "Default coauthorship" },
    entity: { type: "string", enum: ["author", "organisation", "country", "document", "source"], description: "Coauthorship: author (default), organisation or country. Citation kinds: document (default), source (journal) or author. Not used for keywords." },
    counting: { type: "string", enum: ["full", "fractional"], description: "Default full. Fractional pair: 1/(n-1); citation: 1/outdegree; aggregated endpoints split the share." },
    expansion: { type: "string", enum: ["none", "normal-form", "concepts"], description: "Keywords only; default none. Concepts uses only bindings in force, retaining unbound labels." },
    collectionId: { ...string, description: "Restrict to sources in this collection; default whole library" },
    minOccurrences: { type: "number", minimum: 0, description: "Minimum source occurrences per item, default 0" },
    minLinkStrength: { type: "number", minimum: 0, description: "Minimum link weight, default 0" },
  };
  pi.registerTool(tool("library_network", "Bibliometric network", "Build a weighted network with coverage denominators, missing fields and threshold drop counts. No layout or clustering.", "network", networkOptions));
  pi.registerTool(tool("library_network_export", "Export bibliometric network", "Return VOSviewer JSON or map/network TSV strings with a companion description carrying counting, thresholds and denominator; never writes files.", "network_export", {
    ...networkOptions,
    format: { type: "string", enum: ["json", "text"], description: "Default json. Text returns map, network and description; keep all three together." },
  }));
  pi.registerTool({
    name: "library_retrieve",
    label: "Retrieve passages",
    description:
      "Find passages in the full texts stored in a library (HTML, JATS or PDF text), ranked by how well the words of the query match (stop words are ignored; a hit may contain only some of the words, and reports how many it matched out of how many). Every hit names its source, the stored text asset and a character range into it, and is the verbatim block that matched. No match is no_evidence, never a guess; sources with no stored text are listed as degraded. A hit shows that text exists and where; it does not show the text supports anything. Read-only; rebuilds a lexical index on each call.",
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
        match: { type: "string", enum: ["any", "all"], description: "any (default): rank blocks with at least one query word. all: every word in the same block." },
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
