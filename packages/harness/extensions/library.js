import { createLibraryTool, importFolder, LIBRARY_RESULT_LIMIT, listCandidates, listLibrariesTool, queryLibrary, readFromLibrary, registerLibraryTool, renameLibraryTool, querySourcesTool, retrieveFromLibraryIndexed, searchAcrossLibrariesTool, sessionLibraryDefaults } from "../dist/index.js";
import { SOURCE_FIELDS } from "@kinquiria/library";
import { GAP_STEPS } from "../dist/delegation/grounding.js";
import { result } from "./_shared.js";

const cited = { type: "boolean", description: "Also return `cited`: works that the sources of the library cite about the query, for a part of the question that the passages do not support. They come without asking when nothing firm is found." };
/** The passages of one answer, in characters. A provider bridge puts away an answer above 50,000 and the model reads only its beginning. */
const MOST = 40_000;
/** The most pages of a source that one reading gives. */
const MOST_PAGES = 5;
/** The best passages that fit, and how many were left out. */
export const thatFit = (found) => {
  let size = 0;
  const hits = found.hits.filter((hit) => (size += JSON.stringify(hit).length) <= MOST);
  const omitted = found.hits.length - hits.length;
  return omitted === 0 ? found : { ...found, hits, omitted: `${omitted} passages of lower rank did not fit: to see what they say, ask for a part of the question` };
};
/** A search that found nothing firm says what to do now, before anything is inferred. */
const withNext = (all) => {
  const found = thatFit(all);
  return found.hits.every(({ weak }) => weak) ? { ...found, next: GAP_STEPS } : found;
};

const string = { type: "string", minLength: 1 };
const location = {
  workspace: { ...string, description: "Workspace root; this session's project when omitted" },
  libraryRoot: { ...string, description: "Library directory (the one that contains library/); for reading, the project's library when omitted" },
};

const SESSION_KNOWN = new Set(["workspace", "registry", "projectDir"]);
/**
 * The session already knows the project, its registry and, for reading, its library (ADR-0025):
 * those arguments become optional and are filled here, so the agent never asks the person for a path.
 * Writes still name their library: a write is never aimed by default.
 */
function withSession({ allLibraries, ...spec }) {
  const props = spec.parameters.properties;
  // A tool that reads every library on the path (allLibraries) gets no single default library.
  const readRoot = "libraryRoot" in props && spec.annotations?.readOnlyHint === true && !allLibraries;
  const execute = spec.execute;
  return {
    ...spec,
    parameters: {
      ...spec.parameters,
      required: spec.parameters.required.filter((n) => !SESSION_KNOWN.has(n) && !(n === "libraryRoot" && readRoot)),
    },
    async execute(id, params, signal, onUpdate, ctx) {
      const filled = sessionLibraryDefaults(params, ctx?.cwd, { libraryRoot: readRoot });
      if ("projectDir" in props && typeof filled.projectDir !== "string") filled.projectDir = filled.workspace;
      return execute(id, filled, signal, onUpdate, ctx);
    },
  };
}
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function tool(name, label, description, query, extra = {}, required = []) {
  return {
    name,
    label,
    description: `${description} Read-only: never writes, repairs or merges.`,
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    exposure: "deferred", // read-only: callable through capability_call without being declared
    annotations,
    parameters: { type: "object", properties: { ...location, ...extra }, required: ["workspace", "libraryRoot", ...required], additionalProperties: false },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const details = await queryLibrary(query, params);
      return result(details);
    },
  };
}

/** Library queries and additive folder admission; merging is never offered. */
export default function library(pi) {
  const host = { registerTool: (spec) => pi.registerTool(withSession(spec)) };
  const workspace = { workspace: location.workspace };
  const registry = { ...string, description: "Registry JSON file; the one the workbench keeps for this person when omitted" };
  const management = [
    ["list_libraries", "List known libraries", "READ: list registered libraries, names, roots, status and source counts; missing or mismatched libraries remain visible. Never writes.", { ...workspace, registry }, ["registry"], true, (p) => listLibrariesTool(p)],
    ["search_across", "Search a resolution path", "READ: search stored full texts in project libraries.json resolution order. Each library is searched through its own persisted index, by words and by meaning when the embedding model is installed. Hits carry libraryId, qualifiedRef, signals, weak and regions; equal scores retain path precedence, and when only some libraries can be searched by meaning their hits are joined by rank. A passage that several libraries hold comes once, with its other references in also. Reports missing and degraded libraries and each one's vectorEngine. Matching is by words and does not cross languages: pass the question as asked in query and its formulations in the languages the libraries hold in queries (the answer's languages list says which; before the first answer assume English and the researcher's language). A hit with weak: true is a lead to check, not support; no_evidence means do not invent an answer and follow `next`. `cited` names works that these sources cite: where the answer may be, not evidence. Never merges or writes.", { ...workspace, registry, projectDir: { ...string, description: "Project directory containing libraries.json; the workspace when omitted" }, query: string, queries: { type: "array", items: string, maxItems: 5, description: "Other formulations of the same question, merged with query: its translation into each language the libraries hold, or a paraphrase" }, languages: { type: "array", items: string, maxItems: 10, description: "Only sources in these languages: codes from the `languages` field of a previous answer (und: undetermined)" }, limit: { type: "integer", minimum: 1, maximum: 100 }, match: { type: "string", enum: ["any", "all"] }, cited }, ["registry", "projectDir", "query"], true, async (p) => withNext(await searchAcrossLibrariesTool(p))],
    ["create", "Create a named library", "WRITE: create library/ and library.json with an immutable lowercase slug id and display name. Refuses an existing manifest. Additive, attributed to agent:harness; no confirmation. Does not register it automatically.", { ...location, id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,62}$" }, name: string }, ["libraryRoot", "id", "name"], false, (p) => createLibraryTool(p, {})],
    ["register", "Register a named library", "WRITE: add an existing named library to a workspace registry. Ids are unique; a second root for the same id is refused. Additive, attributed to agent:harness; no confirmation. Never moves library files.", { ...location, registry }, ["libraryRoot", "registry"], false, (p) => registerLibraryTool(p)],
    ["rename", "Rename a library", "WRITE: change only a library display name, never its immutable id. A person must confirm; refuses without an interactive session. Attributed to agent:harness.", { ...location, name: string }, ["libraryRoot", "name"], false, (p, ctx, signal) => renameLibraryTool(p, { ui: { hasUI: Boolean(ctx?.hasUI), confirm: (title, message) => ctx.ui.confirm(title, message, { signal }) } })],
  ];
  for (const [name, label, description, properties, required, readOnly, run] of management) {
    host.registerTool({
      name: `library_${name}`, label,
      description: `${description} Paths stay inside the workspace or a library the person registered; symlinks are refused.`,
      executionMode: "sequential", defaultActive: false,
      ...(readOnly && { exposure: "deferred" }), // read-only: callable through capability_call without being declared
      annotations: { ...annotations, readOnlyHint: readOnly, idempotentHint: name !== "create" },
      parameters: { type: "object", properties, required: ["workspace", ...required], additionalProperties: false },
      async execute(_id, params, signal, _onUpdate, ctx) {
        signal?.throwIfAborted();
        const details = await run(params, ctx, signal);
        return result(details);
      },
    });
  }
  host.registerTool({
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
      return result(details);
    },
  });
  host.registerTool(tool("library_reference_tree", "Reference tree", "Walk stored references or citations of a source outward.", "reference_tree", {
    id: { ...string, description: "Source id" },
    direction: { type: "string", enum: ["references", "citations"] },
    maxDepth: { type: "integer", minimum: 1, maximum: 6 },
  }, ["id"]));
  host.registerTool(tool("library_keyword_groups", "Keyword groups", `Group keyword labels that share a normal form (at most ${LIBRARY_RESULT_LIMIT} groups).`, "keyword_groups"));
  host.registerTool(tool("library_author_proposals", "Author merge proposals", `List author records that may be the same person, with evidence (at most ${LIBRARY_RESULT_LIMIT}).`, "author_proposals"));
  host.registerTool(tool("library_keyword_candidates", "Keyword candidates", "Propose keyword candidates for a person, never labels or concepts. Uses source titles and declared keyword labels; abstracts are not stored in the library.", "keyword_candidates", {
    maxCandidates: { type: "integer", minimum: 1, maximum: 100 },
  }));
  host.registerTool(tool("library_bibliometrics", "Bibliometric tables", "Return bibliometric counts with denominators, not statistics about the field; only as complete as the records.", "bibliometrics", {
    top: { type: "integer", minimum: 1, maximum: 50 },
  }));
  const networkOptions = {
    kind: { type: "string", enum: ["coauthorship", "keyword-cooccurrence", "term-cooccurrence", "citation", "cocitation", "bibliographic-coupling"], description: "Default coauthorship" },
    entity: { type: "string", enum: ["author", "organisation", "country", "document", "source"], description: "Coauthorship: author (default), organisation or country. Citation kinds: document (default), source (journal) or author. Not used for keywords." },
    counting: { type: "string", enum: ["full", "fractional"], description: "Default full. Fractional pair: 1/(n-1); citation: 1/outdegree; aggregated endpoints split the share." },
    expansion: { type: "string", enum: ["none", "normal-form", "concepts"], description: "Keywords only; default none. Concepts uses only bindings in force, retaining unbound labels." },
    collectionId: { ...string, description: "Restrict to sources in this collection; default whole library" },
    minOccurrences: { type: "number", minimum: 0, description: "Minimum source occurrences per item, default 0" },
    minLinkStrength: { type: "number", minimum: 0, description: "Minimum link weight, default 0" },
  };
  host.registerTool(tool("library_network", "Bibliometric network", "Build a weighted network with coverage denominators, missing fields and threshold drop counts. No layout or clustering.", "network", networkOptions));
  host.registerTool(tool("library_network_export", "Export bibliometric network", "Return VOSviewer JSON or map/network TSV strings with a companion description carrying counting, thresholds and denominator; never writes files.", "network_export", {
    ...networkOptions,
    format: { type: "string", enum: ["json", "text"], description: "Default json. Text returns map, network and description; keep all three together." },
  }));
  host.registerTool({
    name: "library_retrieve",
    label: "Retrieve passages",
    description:
      "Find passages in the texts stored in a library (HTML, JATS or PDF full text; for a source with no full text, its abstract, flagged abstract-only), ranked by how well the words of the query match and, when the person has installed the embedding model, by meaning too. " +
      "Matching is by WORDS and does not cross languages: put the question as asked in `query` and its formulations in the languages the library holds in `queries` (the answer's `libraryLanguages` says which, with the number of sources in each; before the first answer assume English and the researcher's language), because a question in one language finds little by words in sources written in another. Never drop the question as asked. `languages` narrows the search to sources in those language codes. Stop words are ignored; a hit may contain only some of the words and reports how many it matched out of how many. " +
      "Every hit names its source, the stored text asset and a character range into it, and is the whole passage, verbatim; `signals` says whether words, meaning or both found it. " +
      "Read the result as a contract: a hit with weak: true is a lead to check by reading the source, not support for anything. status no_evidence means nothing relevant was found: do not invent an answer, and follow `next`; no_evidence is not proof that the library lacks the topic. "+
      "`cited` names works that the sources of the library cite about the question: they are not evidence, they say where the answer may be. " +
      "degraded lists what limits the answer: sources with no text (not searched), abstract-only sources (shallow), no vector index or an unavailable embedding model (words only). A hit shows that text exists and where; it does not show the text supports anything. Read-only; keeps a derived index in the project's .workbench and updates it when the library changes.",
    executionMode: "sequential",
    // Active from the start, like library_sources: a provider bridge that snapshots its tools when the
    // session opens (pi-claude) never sees a tool activated later, and an agent that cannot reach the
    // retrieval answered 'no sources' from a title filter (agent test, 2026-10-28).
    defaultActive: true,
    annotations,
    parameters: {
      type: "object",
      properties: {
        ...location,
        query: { ...string, description: "The question as asked, or the words to find; punctuation is not search syntax" },
        queries: { type: "array", items: string, maxItems: 5, description: "Other formulations of the same question, merged with query: its translation into each language the library holds, or a paraphrase" },
        languages: { type: "array", items: string, maxItems: 10, description: "Only sources in these languages: codes from the `libraryLanguages` field of a previous answer (und: undetermined)" },
        sourceIds: { type: "array", items: string, uniqueItems: true, description: "Restrict to these sources" },
        limit: { type: "integer", minimum: 1, maximum: 100 },
        match: { type: "string", enum: ["any", "all"], description: "any (default): rank blocks with at least one query word. all: every word in the same block." },
        cited,
      },
      required: ["workspace", "libraryRoot", "query"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const details = await retrieveFromLibraryIndexed(params);
      return result(withNext(details));
    },
  });
  host.registerTool({
    name: "library_read",
    label: "Read a source",
    description:
      "Read the text of one source in order, whole paragraphs with their pages, as a person reads the paper: by `page` (and how many `pages`), or by `section`. " +
      "Use it after library_retrieve, which shows only cut passages: to find the number, the table or the condition around a hit, to check what a sentence says in full, or when a search does not reach the part that is needed. " +
      "The answer lists the headings with their pages; without page or section it starts at the beginning. `next` means that there is more: call again with it as `after`. no_text: the library holds no text of that source. The text comes from a PDF: tables and equations can be garbled and very short lines are left out, and then say so instead of guessing. Read-only.",
    executionMode: "sequential",
    defaultActive: true, // the same reason as library_retrieve
    annotations,
    parameters: {
      type: "object",
      properties: {
        ...location,
        sourceId: { ...string, description: "The source, as a hit names it: S-0002" },
        page: { type: "integer", minimum: 1, description: "First page to read" },
        pages: { type: "integer", minimum: 1, description: `How many pages, 1 by default; at most ${MOST_PAGES} come at once` },
        section: { ...string, description: "Words of a heading, to read only that section" },
        after: { type: "integer", minimum: 0, description: "The `next` of an earlier answer, to go on" },
      },
      required: ["workspace", "libraryRoot", "sourceId"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      if (!(params.pages > MOST_PAGES)) return result(await readFromLibrary(params));
      const details = await readFromLibrary({ ...params, pages: MOST_PAGES });
      return result({ ...details, omitted: `at most ${MOST_PAGES} pages come at once: go on from page ${(params.page ?? 1) + MOST_PAGES}` });
    },
  });
  host.registerTool({
    name: "library_candidates",
    label: "Candidates for further reading",
    description:
      "List the references of the library's sources that are not sources themselves and carry a DOI: the candidates for further reading, each once, with the reference text as written. Ordered by how many distinct library sources cite them (descending, then DOI ascending), with the source ids and count. Search imports are admitted without a relevance judgement: this counts library sources, not sources a person judged relevant; a future relevance record would enable that distinction. Also counts the references that have no identifier and cannot be followed. Being listed does not make a candidate relevant. Read-only; use library_accept_candidate to take one in, after a person decides.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    exposure: "deferred", // read-only: callable through capability_call without being declared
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
      return result(details);
    },
  });
  host.registerTool({
    name: "library_sources",
    label: "Query the library",
    allLibraries: true,
    description:
      "List, count, sort or group the sources of the project's libraries (all on the project's path, or one libraryRoot). " +
      "`where` is a MongoDB-style filter: a bare value means equal; operators $eq $ne $in $nin $gt $gte $lt $lte $exists $contains (case- and accent-insensitive; on a list, any element) and $not on a field; $and $or $nor over filters. " +
      `Fields: ${Object.entries(SOURCE_FIELDS).map(([name, type]) => `${name} (${type})`).join(", ")}. ` +
      'Examples: how many have a PDF: {"where":{"hasPdf":true},"limit":1} and read total; by year: {"groupBy":"year"}; ' +
      'newest by an author: {"where":{"authors":{"$contains":"gomez"}},"sort":[{"field":"year","order":"desc"}]}. ' +
      "Rows are short (use fields to pick); total is the count before paging. Metadata only: to search inside texts use library_retrieve.",
    executionMode: "sequential",
    // The most common question about a library; active from the start so no lookup precedes it.
    defaultActive: true,
    annotations,
    parameters: {
      type: "object",
      properties: {
        workspace: location.workspace,
        libraryRoot: { ...string, description: "One library directory; every library on the project's path when omitted" },
        where: { type: "object", description: "MongoDB-style filter over the fields above" },
        sort: { type: "array", maxItems: 4, items: { type: "object", properties: { field: { type: "string", enum: Object.keys(SOURCE_FIELDS) }, order: { type: "string", enum: ["asc", "desc"] } }, required: ["field"], additionalProperties: false } },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Rows per page, 20 by default" },
        offset: { type: "integer", minimum: 0 },
        fields: { type: "array", items: { type: "string", enum: Object.keys(SOURCE_FIELDS) }, minItems: 1, uniqueItems: true },
        groupBy: { type: "string", enum: Object.keys(SOURCE_FIELDS), description: "Count per value instead of rows" },
      },
      required: [],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const { workspace, libraryRoot, registry, ...query } = params;
      const details = querySourcesTool({ workspace, ...(libraryRoot ? { libraryRoot } : {}), ...(registry ? { registry } : {}), query });
      return result(details);
    },
  });
}
