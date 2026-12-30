import { readFileSync } from "node:fs";
import { buildContextCard, envSetting, buildWorkspaceIndex, WORKSPACE_KINDS, workspaceNeighbors, workspaceRead, workspaceSearch } from "../dist/index.js";
import { result, tellOnce } from "./_shared.js";

const string = { type: "string", minLength: 1 };
const where = {
  workspace: { ...string, description: "Explicit authorized local workspace root" },
  notesDir: { ...string, description: "Workspace-relative notes directory; the project's notes folder when omitted" },
  proposalsRoot: { ...string, description: "Workspace-relative proposals directory, for example research/proposals" },
  ledgerRoot: { ...string, description: "Existing ledger directory inside the workspace" },
  libraryRoot: { ...string, description: "Existing library directory inside the workspace" },
};
const kinds = { type: "array", items: { type: "string", enum: WORKSPACE_KINDS }, uniqueItems: true };
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function tool(name, label, description, properties, required, run) {
  return {
    name, label, description: `${description} Read-only.`, executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    exposure: "deferred", // read-only: callable through capability_call without being declared
    annotations,
    parameters: { type: "object", properties: { ...where, ...properties }, required: ["workspace", ...required], additionalProperties: false },
    async execute(_id, params, signal) { signal?.throwIfAborted(); return result(run(params)); },
  };
}

/**
 * The agent pulls workspace knowledge on demand (ADR-0014). The context card is added to a turn
 * only when the workbench says what the person has in front: in its own process through a function, or in
 * the file named by KINQUIRIA_UI_STATE.
 */
export default function workspace(pi) {
  pi.registerTool(tool("workspace_search", "Search the workspace",
    "Search notes, proposals, claims and references. Returns one line per hit (id, kind, title, the tags of a note, locator, revision), never content; use workspace_read for an item. Paginated with a cursor; 10 hits by default.",
    { query: { ...string, description: "Words to look for. With tags it can be left out: every note that has them" }, kinds, tags: { type: "array", items: string, minItems: 1, uniqueItems: true, description: "Only notes that have all these tags" }, scope: { ...string, description: "A workspace-relative file or an id: only it and what links to or from it" }, limit: { type: "integer", minimum: 1, maximum: 50 }, cursor: string },
    [], (p) => {
      const found = workspaceSearch(p);
      return found.total > 0 ? found : { ...found, note: p.tags ? "No note has all these tags and words. Fewer tags find more." : "Only notes, proposals, claims and kept references were searched, not the text of the project's files. A word or a citation key of a manuscript, a .bib or a script is found there with files_search." };
    }));
  pi.registerTool(tool("workspace_read", "Read a workspace item",
    "Read one workspace item under a token cap. A longer item is truncated and returns `next`, the part to ask for to continue. The result says which id and revision were read, and in `about` what a note was made on (the source of a library and its page, a file, a notebook, a link).",
    { id: string, part: { ...string, description: 'A pointer like "chars:2000" from an earlier read' }, maxTokens: { type: "integer", minimum: 50, maximum: 8000 } },
    ["id"], (p) => workspaceRead(p)));
  pi.registerTool(tool("workspace_neighbors", "Workspace links",
    "One step of links and backlinks from a workspace item, as one line per item.",
    { id: string, kinds }, ["id"], (p) => workspaceNeighbors(p)));
  pi.on("before_agent_start", (_event, ctx) => {
    const file = envSetting("UI_STATE");
    const state = globalThis[Symbol.for("kinquiria.looking")]?.() ?? (file ? JSON.parse(readFileSync(file, "utf8")) : undefined);
    if (typeof state?.workspace !== "string") return undefined;
    const card = buildContextCard(state, buildWorkspaceIndex({ workspace: state.workspace, ...(state.proposalsRoot ? { proposalsRoot: state.proposalsRoot } : {}) }));
    // A message, and only when the person moved: in the instructions it would make the provider read everything again.
    return tellOnce(ctx, "looking", `What the person is looking at from now on (ids and counts only; read items with workspace_read):\n${card.text}`);
  });
}
